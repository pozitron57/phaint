// Файловые диалоги и IPC. Рендерер получает непрозрачные идентификаторы выбранных файлов.
// У каждого окна своя резервная копия; закрытие и его отмена отвечают главному процессу.
import { t } from '../src/core/language.ts';
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { ExportHistory } from './export-history.ts';
import { exportFormat, exportName, repeatExportName, workingName,workingFormat } from '../src/files/names.ts';
import { basename, join, dirname, resolve, isAbsolute } from 'node:path';
import { mkdir, rm, stat, realpath, readFile, writeFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import type { ExportFormat, FileRef, OpenFile, RecoveryFile, UnsavedChoice } from '../src/files/api.ts';
import { MAX_FILE_BYTES } from '../src/files/codec.ts';
import { AtomicWriter, atomicWrite, readLimited, readOptional, WriteQueue } from './storage.ts';
import { beginRecoveryWrite } from './recovery.ts';
import { DocumentPaths, documentPath } from './document-paths.ts';
import { renderPdf, renderAnnotatedPdf } from './pdf.ts';
import { imageTypes } from '../src/files/binary.ts';
import { cancelled } from '../src/core/cancel.ts';

interface Entry { path: string; stamp: string | null }
interface TestChoices { opens?: Array<string | null>; saves?: Array<string | null>; whiteBackground?:boolean; unsaved?: UnsavedChoice[]; recovery?: boolean; reload?: boolean }
export interface SvgSaveNative {
  showSvgSavePanel(handle:Buffer,path:string,title:string,prompt:string,label:string,checked:boolean,
    done:(path:string|null,checked:boolean)=>void):void;
}
const stamp = async (path: string): Promise<string | null> => {
  try { const s = await stat(path); return `${s.mtimeMs}:${s.size}:${s.ino}`; }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null; throw e; }
};

export function installFiles(showDocument:(win:BrowserWindow)=>void, testing: boolean, recoverForTest = false, native?:SvgSaveNative|null) {
  const entries = new Map<string, Entry>();
  const documents = new DocumentPaths<BrowserWindow>();
  const queue = new WriteQueue();
  const recoveryPaths = new WeakMap<Electron.WebContents, string>();
  const initialPaths = new WeakMap<Electron.WebContents, string>();
  const recoveryPath = (event: { sender: Electron.WebContents }): string => {
    const path = recoveryPaths.get(event.sender);
    if (!path) throw new Error(t('error.windowClosed'));
    return path;
  };
  const exports = new ExportHistory(join(app.getPath('userData'), 'export-history'));
  const recentPath = join(app.getPath('userData'), 'recent.json');
  const testRoot = join(app.getPath('userData'), 'files');
  let choices: TestChoices = { recovery: recoverForTest };
  const errors: string[] = [];
  const warnings: string[] = [];
  const initialWarnings=new WeakMap<BrowserWindow,string>();
  let lastDialog:{defaultPath:string;format:string}|null=null;
  const writers = new Map<string, { writer: AtomicWriter; entry: Entry; initialStamp: string | null; owner: Electron.WebContents; recovery?: boolean }>();
  const allowedClose = new WeakSet<BrowserWindow>();
  const closing = new Map<BrowserWindow, { promise: Promise<boolean>; resolve: (closed: boolean) => void }>();
  const settleClose = (win: BrowserWindow, closed: boolean): void => {
    closing.get(win)?.resolve(closed);
    closing.delete(win);
  };
  const windowOf = (e: { sender: Electron.WebContents }): BrowserWindow => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win) throw new Error(t('error.windowClosed'));
    return win;
  };
  const register = async (path: string): Promise<FileRef> => {
    const handle = randomUUID();
    entries.set(handle, { path, stamp: await stamp(path) });
    return { handle, name: basename(path) };
  };
  const alreadyOpen=(win:BrowserWindow,path:string):void=>{
    showDocument(win);
    const message=t('file.alreadyOpen',{name:basename(path)});
    if(testing)warnings.push(message);
    // Второй запрос из Finder может опередить даже загрузку страницы первого окна.
    if(initialPaths.has(win.webContents))initialWarnings.set(win,message);
    else win.webContents.send('files:warning',message);
  };
  const reserve=async(win:BrowserWindow,path:string,writing=false):Promise<boolean>=>{
    const file=await documentPath(path);
    if(win.isDestroyed())return false;
    const owner=documents.owner(file);
    if(!owner||owner===win){
      // При несохранённых правках уже будет запрос canLeave. Даже у чистого
      // рисунка повторное чтение сбрасывает историю отмены и текущий вид.
      if(owner===win&&!writing&&file.id&&!win.isDocumentEdited()){
        const message=t('file.confirmReload',{name:basename(path)});
        if(testing)warnings.push(message);
        const reload=testing?(choices.reload??true):(await dialog.showMessageBox(win,{
          type:'question',message,detail:t('file.reloadHistory'),buttons:[t('settings.cancel'),t('file.reload')],
          defaultId:0,cancelId:0,
        })).response===1;
        if(!reload||win.isDestroyed())return false;
      }
      documents.reserve(win,file);
      return true;
    }
    if(writing){
      const message=t('file.busyDestination',{name:basename(path)});
      if(testing)warnings.push(message);
      else await dialog.showMessageBox(win,{type:'warning',message,buttons:[t('file.ok')]});
    }else alreadyOpen(owner,path);
    return false;
  };
  // Если к выбранному имени пришлось дописать расширение, панель ещё не
  // подтверждала замену файла по итоговому пути.
  const destination=async(win:BrowserWindow,path:string,chosen:string):Promise<FileRef|null>=>{
    if(!await reserve(win,path,true))return null;
    const ref=await register(path);
    if(path!==chosen&&entries.get(ref.handle)!.stamp!==null){
      const replace=!testing&&(await dialog.showMessageBox(win,{type:'warning',
        message:t('file.saveDrawing'),detail:basename(path),buttons:[t('settings.cancel'),t('file.replaceExisting')],
        defaultId:0,cancelId:0})).response===1;
      if(!replace){entries.delete(ref.handle);return null;}
    }
    return ref;
  };
  const testPath = (name: string): string => {
    if (!/^(?:[\wа-яА-ЯёЁ -]+\/)*[\wа-яА-ЯёЁ .-]+\.(phaint|svgz?|pdf|png|jpe?g|webp|gif|bmp)$/i.test(name) || name.includes('..')) throw new Error(t('error.testFileName'));
    return join(testRoot, name);
  };
  const openPath=async(path:string):Promise<OpenFile>=>{
    const ref=await register(path),extension=path.split('.').pop()!.toLowerCase();
    if((await stat(path)).size>MAX_FILE_BYTES)throw new Error(t('file.theFileIsLargerThan256Mb'));
    const content=extension==='svg'?{type:'svg' as const,text:await readLimited(path)}
      :extension==='phaint'||extension==='svgz'?{type:extension as 'phaint'|'svgz',bytes:new Uint8Array(await readFile(path))}
      :extension==='pdf'
      ?{type:'pdf' as const,mime:'application/pdf',bytes:new Uint8Array(await readFile(path))}
      :{type:'image' as const,mime:imageTypes[extension],bytes:new Uint8Array(await readFile(path))};
    if(content.type==='image'&&!content.mime)throw new Error(t('file.unsupportedImage'));
    if(await stamp(path)!==entries.get(ref.handle)!.stamp)throw new Error(t('file.changedDuringRead'));
    return {...ref,...content};
  };

  const absolutePath=(value:unknown):value is string=>typeof value==='string'&&isAbsolute(value)&&!value.includes('\0');
  const readRecent=async():Promise<{path:string;openDirectory?:string}|null>=>{
    const text=await readOptional(recentPath);if(!text)return null;
    const value=JSON.parse(text);
    if(!absolutePath(value?.path))throw new Error(t('file.invalidRecentPath'));
    // У прежнего профиля есть только последний рабочий файл.
    const openDirectory=value.version===1?dirname(value.path):value.openDirectory;
    return {path:value.path,openDirectory:absolutePath(openDirectory)?openDirectory:undefined};
  };
  ipcMain.handle('files:initial',e=>{
    const path=initialPaths.get(e.sender);
    return path?register(path):null;
  });
  ipcMain.handle('files:reserve',(e,ref:FileRef)=>{
    const entry=entries.get(ref?.handle);if(!entry)throw new Error(t('file.missingSelection'));
    return reserve(windowOf(e),entry.path);
  });
  ipcMain.on('files:finished',(e,current:FileRef|null)=>{
    const win=BrowserWindow.fromWebContents(e.sender);
    if(!win)return;
    const path=current?entries.get(current.handle)?.path:undefined;
    documents.finish(win,path);
    const message=initialWarnings.get(win);
    if(message&&path)win.webContents.send('files:warning',message);
    initialWarnings.delete(win);
    initialPaths.delete(e.sender);
  });
  ipcMain.handle('files:recent',async()=>queue.run(async()=>{
    const recent=await readRecent();
    return recent?register(recent.path):null;
  }));
  ipcMain.handle('files:changed-on-disk',async(_e,ref:FileRef)=>{
    const entry=entries.get(ref?.handle);if(!entry)throw new Error(t('file.missingSelection'));
    return await stamp(entry.path)!==entry.stamp;
  });
  ipcMain.handle('files:read',async(_e,ref:FileRef)=>{
    const entry=entries.get(ref?.handle);if(!entry)throw new Error(t('file.missingSelection'));
    try{return await openPath(entry.path);}
    catch(error){
      if((error as NodeJS.ErrnoException).code==='ENOENT')throw new Error(t('file.moved', {name:basename(entry.path)}));
      throw error;
    }
  });
  ipcMain.handle('files:remember',async(e,ref:FileRef,action:'open'|'save')=>queue.run(async()=>{
    const entry=entries.get(ref?.handle);if(!entry||entry.stamp===null)throw new Error(t('error.rememberUnopened'));
    // После rename у файла новый inode. Освобождаем прежние жёсткие ссылки.
    if(action==='save'){
      const file=await documentPath(entry.path);
      documents.reserve(windowOf(e),file);
    }
    const openDirectory=action==='open'?dirname(entry.path):(await readRecent().catch(()=>null))?.openDirectory;
    await atomicWrite(recentPath,JSON.stringify({version:2,path:entry.path,openDirectory}));
  }));

  ipcMain.handle('files:open', async e => {
    const win = windowOf(e);
    const directory=(await queue.run(readRecent).catch(()=>null))?.openDirectory;
    const defaultPath=directory&&(await stat(directory).catch(()=>null))?.isDirectory()?directory:undefined;
    let path: string | undefined;
    if (testing) { lastDialog={format:'open',defaultPath:defaultPath??''};const name = choices.opens?.shift(); if (name) path = testPath(name); }
    else {
      const result = await dialog.showOpenDialog(win, { title: t('file.openDrawingOrPdf'), buttonLabel: t('file.open'), defaultPath, filters: [{ name: t('file.drawingsAndPdfs'), extensions: ['phaint','svg','svgz','pdf',...Object.keys(imageTypes)] },{name:'Phaint',extensions:['phaint']},{name:'SVG / SVGZ',extensions:['svg','svgz']},{name:t('file.images'),extensions:Object.keys(imageTypes)},{name:'PDF',extensions:['pdf']}], properties: ['openFile'] });
      if (!result.canceled) path = result.filePaths[0];
    }
    if (!path || !await reserve(win,path)) return null;
    return openPath(path);
  });
  ipcMain.handle('files:choose-save', async (e, current: FileRef | null, saveAs: boolean, selection=false, whiteBackground=false, gzip=false) => {
    const win = windowOf(e);
    const previous = current ? entries.get(current.handle)?.path : undefined;
    if (!saveAs && !selection && current && previous && workingFormat(previous))return {handle:current.handle,name:basename(previous)};
    const svg=gzip?'svgz':'svg';
    const defaultPath=join(previous?dirname(previous):'',selection?exportName(current?.name,svg,true):workingName(current?.name));
    let format=workingFormat(defaultPath)!;
    if(testing)lastDialog={defaultPath,format};
    let path: string | undefined;
    if (testing) {
      const name = choices.saves?.shift(); if (name) path = testPath(name);
      whiteBackground=choices.whiteBackground??whiteBackground;
    } else if(!selection&&native?.showSvgSavePanel){
      const result=await new Promise<{path:string|null;checked:boolean}>(done=>
        native.showSvgSavePanel(win.getNativeWindowHandle(),defaultPath,t('file.saveDrawing'),t('settings.save'),t('file.saveWhiteBackground'),whiteBackground===true,
          (path,checked)=>done({path,checked})));
      path=result.path??undefined;whiteBackground=result.checked;
    } else {
      if(!selection){
        const formats=['phaint','svg','svgz'] as const;
        const options=await dialog.showMessageBox(win,{message:t('file.saveDrawing'),buttons:['Phaint','SVG','SVGZ',t('settings.cancel')],
          defaultId:formats.indexOf(format),cancelId:3,checkboxLabel:t('file.saveWhiteBackground'),checkboxChecked:whiteBackground===true});
        if(options.response===3)return null;
        format=formats[options.response];
        whiteBackground=options.checkboxChecked;
      }
      const result = await dialog.showSaveDialog(win, { title: selection?t('file.saveSelectionAs'):t('file.saveDrawing'), buttonLabel: t('settings.save'), defaultPath:defaultPath.replace(/\.[^.]+$/,'.'+format), filters: [{ name: format.toUpperCase(), extensions: [format] }], properties: ['createDirectory', 'showOverwriteConfirmation'] });
      if (!result.canceled) path = result.filePath;
    }
    if (!path) return null;
    const chosen=path;
    if (selection?!path.toLowerCase().endsWith('.'+svg):!workingFormat(path))path+='.'+format;
    if(selection&&previous){
      const [target,source]=await Promise.all([realpath(path).catch(()=>resolve(path!)),realpath(previous).catch(()=>resolve(previous))]);
      if(target===source)throw new Error(t('file.selectionOverwritesSource'));
    }
    const ref=await destination(win,path,chosen);
    return selection||!ref?ref:{...ref,whiteBackground};
  });
  ipcMain.handle('files:export-formats', async (_e, current: FileRef) => {
    const source = entries.get(current.handle)?.path;
    if (!source) return {};
    const [drawing, selection] = await Promise.all([exports.read(source, false), exports.read(source, true)]);
    return { drawing: exportFormat(drawing), selection: exportFormat(selection) };
  });
  ipcMain.handle('files:remember-export', (_e, current: FileRef, selected: boolean, target: FileRef) => queue.run(async () => {
    const source = entries.get(current.handle)?.path, entry = entries.get(target.handle);
    if (source && entry?.stamp && exportFormat(entry.path)) await exports.write(source, selected, entry.path);
  }));
  ipcMain.handle('files:choose-export',async(e,current:FileRef|null,format:ExportFormat,selection:boolean,last?:FileRef)=>{
    if(!['svg','svgz','pdf','png','jpg'].includes(format))throw new Error(t('error.unknownFormat'));
    const win=windowOf(e),previous=current?entries.get(current.handle)?.path:undefined;
    const remembered = previous ? await exports.read(previous, selection) : null;
    const lastPath = remembered ?? (last && entries.get(last.handle)?.path);
    const suggested = lastPath && join(dirname(lastPath), repeatExportName(basename(lastPath), format));
    const defaultPath = suggested && suggested !== previous ? suggested
      : join(previous ? dirname(previous) : '', exportName(current?.name, format, selection));
    if(testing)lastDialog={defaultPath,format};
    let path:string|undefined;
    if(testing){const name=choices.saves?.shift();if(name)path=testPath(name);}
    else{
      const result=await dialog.showSaveDialog(win,{title:t('file.exportDrawing'),buttonLabel:t('file.export'),defaultPath,filters:[{name:format.toUpperCase(),extensions:[format]}],properties:['createDirectory','showOverwriteConfirmation']});
      if(!result.canceled)path=result.filePath;
    }
    if(!path)return null;
    const chosen=path;
    if(!path.toLowerCase().endsWith(`.${format}`))path+=`.${format}`;
    if(previous){
      const [target,source]=await Promise.all([realpath(path).catch(()=>resolve(path!)),realpath(previous).catch(()=>resolve(previous))]);
      if(target===source)throw new Error(t('file.exportOverwritesSource'));
    }
    return destination(win,path,chosen);
  });
  const pdfJobs=new Map<string,{owner:Electron.WebContents;controller:AbortController;done:Promise<Uint8Array>}>();
  const pdfJob=(owner:Electron.WebContents,id:unknown,run:(signal:AbortSignal)=>Promise<Uint8Array>)=>{
    if(id!==undefined&&(typeof id!=='string'||id.length>100))throw new Error(t('error.pdfOperation'));
    const key=`${owner.id}:${id??randomUUID()}`;
    if(pdfJobs.has(key))throw new Error(t('error.pdfBusy'));
    const controller=new AbortController(),abort=()=>controller.abort(cancelled());
    owner.once('destroyed',abort);
    const done=run(controller.signal).finally(()=>{pdfJobs.delete(key);owner.removeListener('destroyed',abort);});
    pdfJobs.set(key,{owner,controller,done});return done;
  };
  ipcMain.handle('files:pdf',(e,svg:string,width:number,height:number,id?:string)=>pdfJob(e.sender,id,signal=>renderPdf(svg,width,height,false,signal)));
  ipcMain.handle('files:annotated-pdf',(e,request,id?:string)=>pdfJob(e.sender,id,signal=>renderAnnotatedPdf(request,signal)));
  ipcMain.handle('files:cancel-pdf',async(e,id:unknown)=>{
    if(typeof id!=='string')return;
    const job=pdfJobs.get(`${e.sender.id}:${id}`);
    if(job?.owner===e.sender){job.controller.abort(cancelled());await job.done.catch(()=>undefined);}
  });
  ipcMain.handle('files:write-binary',async(_e,ref:FileRef,bytes:Uint8Array)=>queue.run(async()=>{
    const entry=entries.get(ref?.handle);
    if(!entry||!(/\.(phaint|svgz|pdf|png|jpg)$/i.test(entry.path)))throw new Error(t('error.chooseExport'));
    if(!(bytes instanceof Uint8Array)||bytes.byteLength>MAX_FILE_BYTES)throw new Error(t('error.fileTooLarge'));
    if(await stamp(entry.path)!==entry.stamp)throw new Error(t(workingFormat(entry.path)?'file.changedBeforeSave':'file.exportConflict'));
    const writer=await AtomicWriter.create(entry.path);
    try{
      await writer.write(bytes);
      if(await stamp(entry.path)!==entry.stamp)throw new Error(t(workingFormat(entry.path)?'file.changedDuringSave':'file.changedDuringExport'));
      await writer.commit();entry.stamp=await stamp(entry.path);
    }finally{await writer.abort();}
  }));
  ipcMain.handle('files:write', async (_e, ref: FileRef, text: string) => queue.run(async () => {
    const entry = entries.get(ref?.handle);
    if (!entry) throw new Error(t('error.chooseSave'));
    if (typeof text !== 'string' || Buffer.byteLength(text) > MAX_FILE_BYTES) throw new Error(t('error.svgTooLarge'));
    if (await stamp(entry.path) !== entry.stamp) throw new Error(t('file.changedBeforeSave'));
    await atomicWrite(entry.path, text);
    entry.stamp = await stamp(entry.path);
  }));
  ipcMain.handle('files:write-begin', async (e, ref: FileRef) => queue.run(async () => {
    const entry = entries.get(ref?.handle);
    if (!entry) throw new Error(t('error.chooseSave'));
    if (await stamp(entry.path) !== entry.stamp) throw new Error(t('file.changedBeforeStreaming'));
    const ticket = randomUUID();
    writers.set(ticket, { writer: await AtomicWriter.create(entry.path), entry, initialStamp: entry.stamp, owner: e.sender });
    return ticket;
  }));
  ipcMain.handle('files:write-chunk', async (e, ticket: string, chunk: Uint8Array) => queue.run(async () => {
    const task = writers.get(ticket);
    if (!task || task.owner !== e.sender || !(chunk instanceof Uint8Array) || chunk.byteLength > 1024 * 1024) throw new Error(t('error.svgChunk'));
    await task.writer.write(chunk);
  }));
  ipcMain.handle('files:recovery-begin', async (e, name: string, savedAt: string) => queue.run(async () => {
    const ticket = randomUUID();
    const path = recoveryPath(e);
    const entry = { path, stamp: await stamp(path) };
    const writer = await beginRecoveryWrite(path, name, savedAt);
    writers.set(ticket, { writer, entry, initialStamp: entry.stamp, owner: e.sender, recovery: true });
    return ticket;
  }));
  ipcMain.handle('files:write-finish', async (e, ticket: string) => queue.run(async () => {
    const task = writers.get(ticket);
    if (!task || task.owner !== e.sender) throw new Error(t('error.noSave'));
    try {
      if (await stamp(task.entry.path) !== task.initialStamp) throw new Error(t('file.changedDuringSave'));
      if (task.recovery) await task.writer.write(new TextEncoder().encode('}'));
      await task.writer.commit();
      task.entry.stamp = await stamp(task.entry.path);
    } finally { await task.writer.abort(); writers.delete(ticket); }
  }));
  ipcMain.handle('files:write-abort', async (e, ticket: string) => queue.run(async () => {
    const task = writers.get(ticket);
    if (task?.owner === e.sender) { await task.writer.abort(); writers.delete(ticket); }
  }));
  ipcMain.handle('files:confirm-unsaved', async (e, name: string): Promise<UnsavedChoice> => {
    if (testing) return choices.unsaved?.shift() ?? 'cancel';
    const { response } = await dialog.showMessageBox(windowOf(e), { type: 'question', message: t('file.saveChanges', {name}), detail: t('file.discardWarning'), buttons: [t('settings.save'), t('file.donTSave'), t('settings.cancel')], defaultId: 0, cancelId: 2, noLink: true });
    return (['save', 'discard', 'cancel'] as const)[response];
  });
  ipcMain.handle('files:recovery-read', async e => queue.run(async (): Promise<RecoveryFile | null> => {
    const text = await readOptional(recoveryPath(e));
    if (!text) return null;
    const raw: unknown = JSON.parse(text);
    if (!raw || typeof raw !== 'object') throw new Error(t('file.theBackupIsDamaged'));
    const o = raw as { data?: unknown; name?: unknown; savedAt?: unknown };
    if ((!o.data || (typeof o.data !== 'string' && typeof o.data !== 'object')) || typeof o.name !== 'string' || typeof o.savedAt !== 'string') throw new Error(t('file.theBackupIsDamaged'));
    return { name: o.name, savedAt: o.savedAt, data: typeof o.data === 'string' ? o.data : JSON.stringify(o.data) };
  }));
  ipcMain.handle('files:recovery-defer',e=>queue.run(async()=>{
    recoveryPath(e);
    recoveryPaths.set(e.sender,join(app.getPath('userData'),`recovery-${randomUUID()}.json`));
  }));
  ipcMain.handle('files:recovery-write', async (e, file: RecoveryFile | null) => queue.run(async () => {
    const path = recoveryPath(e);
    if (file === null) { await rm(path, { force: true }); return; }
    if (!file || typeof file.data !== 'string' || typeof file.name !== 'string' || typeof file.savedAt !== 'string' || Buffer.byteLength(file.data) > MAX_FILE_BYTES) throw new Error(t('error.invalidBackup'));
    await atomicWrite(path, JSON.stringify(file));
  }));
  ipcMain.handle('files:confirm-recovery', async (e, name: string) => {
    if (testing) return choices.recovery ?? false;
    const { response } = await dialog.showMessageBox(windowOf(e), { type: 'question', message: t('file.recoveryPrompt'), detail: t('file.restoreBackup', {name}), buttons: [t('file.restore'), t('file.startWithABlankCanvas')], defaultId: 0, cancelId: 1, noLink: true });
    return response === 0;
  });
  ipcMain.on('files:status', (e, name: string, dirty: boolean) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win || win.isDestroyed()) return;
    win.setTitle(`${name}${dirty ? ' •' : ''} — Phaint`);
    win.setDocumentEdited(dirty);
  });
  ipcMain.handle('files:error', async (e, message: string) => {
    if (testing) { errors.push(message); return; }
    await dialog.showMessageBox(windowOf(e), { type: 'error', message: t('file.couldNotCompleteTheAction'), detail: message, buttons: [t('file.ok')] });
  });
  ipcMain.on('files:close-ready', (e, ready = true) => {
    const win = windowOf(e);
    if (!ready) { settleClose(win, false); return; }
    void queue.idle().then(() => {
      if (win.isDestroyed()) return;
      allowedClose.add(win);
      win.close();
    });
  });

  // Управление тестовыми диалогами и файлами доступно только с --run/--smoke-test.
  ipcMain.handle('test:files', async (e, action: string, data: { name?: string; text?: string; bytes?:Uint8Array; choices?: TestChoices }) => {
    if (!testing) return null;
    if (action === 'choices') { choices = data.choices ?? {}; return true; }
    if (action === 'errors') return [...errors];
    if (action === 'warnings') return [...warnings];
    if (action === 'recoveryFiles') return (await readdir(app.getPath('userData'))).filter(name=>/^recovery.*\.json$/.test(name));
    if (action === 'jobs') return {writers:[...writers.values()].filter(j=>j.owner===e.sender).length,pdf:[...pdfJobs.values()].filter(j=>j.owner===e.sender).length};
    if (action === 'lastDialog') return lastDialog;
    if (action === 'recent') return readOptional(recentPath).then(text=>text?JSON.parse(text).path:null);
    if (action === 'edit'&&(data.name==='copy'||data.name==='paste')) { e.sender.send('edit:command',data.name);return true; }
    if (action === 'close') { windowOf(e).close(); return true; }
    const path = testPath(data.name ?? 'test.svg');
    if (action === 'prepare') { await mkdir(testRoot, { recursive: true }); await atomicWrite(path, data.text ?? ''); return path; }
    if (action === 'prepareBytes') { await mkdir(dirname(path),{recursive:true});await writeFile(path,data.bytes!);return path; }
    if (action === 'read') return readLimited(path);
    if (action === 'readBytes') return new Uint8Array(await readFile(path));
    if (action === 'size') return (await stat(path)).size;
    if (action === 'remove') {await rm(path,{force:true});return true;}
    return null;
  });
  return {
    async openExternal(path:string,create:()=>BrowserWindow|undefined) {
      const file=await documentPath(path);
      const owner=documents.owner(file);
      if(owner){alreadyOpen(owner,path);return owner;}
      const win=create();
      if(win)documents.reserve(win,file);
      return win;
    },
    attach(win: BrowserWindow, slot = `recovery-${randomUUID()}.json`,initialPath?:string) {
      const contents = win.webContents;
      if(initialPath)initialPaths.set(contents,initialPath);
      recoveryPaths.set(contents, join(app.getPath('userData'), slot));
      win.on('closed', () => {
        documents.finish(win);
        settleClose(win, true);
        void queue.run(async () => {
          for (const [ticket, task] of writers) if (task.owner === contents) { await task.writer.abort(); writers.delete(ticket); }
        });
      });
      win.on('close', e => {
        if (allowedClose.has(win)) return;
        e.preventDefault();
        win.webContents.send('files:command', 'close');
      });
    },
    close(win: BrowserWindow): Promise<boolean> {
      if (win.isDestroyed()) return Promise.resolve(true);
      const pending = closing.get(win);
      if (pending) return pending.promise;
      let resolve!: (closed: boolean) => void;
      const promise = new Promise<boolean>(done => { resolve = done; });
      closing.set(win, { promise, resolve });
      win.close();
      return promise;
    },
    idle: () => queue.idle(),
    isClosing: (win: BrowserWindow) => allowedClose.has(win),
  };
}
