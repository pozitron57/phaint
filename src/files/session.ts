// Жизненный цикл документа: сохранить/открыть/закрыть, признак изменений и резервная копия.
// Запись снимка не помечает более поздние штрихи сохранёнными. Автокопия только при изменениях,
// через 5 с тишины, максимум через минуту; тяжёлая сериализация идёт в Worker.
import { t } from '../core/language.ts';
import type { App } from '../app.ts';
import type { ExportFormats, FileRef, OpenFile, RecoveryFile } from './api.ts';
import type { DocumentData } from './codec.ts';
import type { PhaintPngCache } from './phaint-png.ts';
import { DocumentWorker } from './worker-client.ts';
import { InkCache } from './ink-cache.ts';
import { FileProcessing } from './processing.ts';
import { abortable, checkCancelled, isCancelled } from '../core/cancel.ts';
import { openSvg, sanitizeSvgObjects } from './svg-import.ts';
import { flatErasures } from '../core/erasures.ts';
import { objectMatrix, localBounds } from '../core/transform.ts';
import { bboxUnion, bboxIntersects, matBBox, type BBox } from '../core/geom.ts';
import { prepareObjects } from '../view/draw.ts';
import { isPdfPage, objectBounds, usesMultiply, type Obj } from '../core/types.ts';
import { exportSize } from './codec.ts';
import { browserPdf, chooseExport, rasterExport, type ExportChoice } from './export.ts';
import { VECTOR_QUALITY, vectorOptions, exportHasGrid } from './export-options.ts';
import { utf8Size, type FileWriteStats, type LastFileWrite, type SvgFileResult } from './file-stats.ts';
import { preferredExport,workingFormat } from './names.ts';
import { openImage } from './image-import.ts';
import { PdfView } from './pdf-view.ts';
import type { PdfSource, PdfExportRequest, PdfLayer, PdfPaper, PdfPaperExport } from './pdf-types.ts';
import { choosePdfMode } from '../ui/pdf-open.ts';
import { openPdfObjects } from './pdf-objects.ts';

type OpenedDocument=DocumentData & {pngCache?:PhaintPngCache};

export class DocumentSession {
  private app: App;
  readonly worker = new DocumentWorker();
  file: FileRef | null = null;
  private savedBytes?:number;
  private pngCache:PhaintPngCache=new Map();
  private inkCache=new InkCache();
  private whiteBackground = false;
  private exportFormats: ExportFormats = {};
  private exportTargets: Partial<Record<keyof ExportFormats, FileRef>> = {};
  private processing: FileProcessing | null = null;
  get processingFile(): boolean { return this.processing !== null; }
  cancelProcessing(): boolean { return this.processing?.cancel() ?? false; }
  private pdf:PdfSource|undefined;
  private pdfPaper:PdfPaper[]|undefined;
  private pdfView:PdfView|null=null;
  busy = false;
  baseScale = 1;
  generation = 0;
  lastWrite:LastFileWrite|null=null;
  private savedState: number;
  private savedGrid: string;
  private lastTitle?:{name:string;dirty:boolean};
  private switching = false;
  private timer = 0;
  private due = 0;
  private epoch = 0;
  private recoveryChain: Promise<void> = Promise.resolve();
  private backupErrorShown = false;
  private active: Promise<boolean> | null = null;
  private closePending = false;
  private initializing = true;
  readonly ready: Promise<void>;

  constructor(app: App) {
    this.app = app;
    this.savedState = app.history.state;
    this.savedGrid = this.gridKey();
    const viewChanged=app.view.onChange;
    app.view.onChange=()=>{viewChanged?.();this.pdfView?.schedule();};
    app.doc.onChange(change=>{
      if(this.pdfView&&(change.added.some(isPdfPage)||change.removed.some(isPdfPage)))this.pdfView.schedule();
      this.changed();
    });
    app.platform.files.onCommand(command => {
      if (command === 'close') void this.close();
      else if (command === 'open') void this.open();
      else if (command === 'new') void this.newDocument();
      else if (command === 'export') void this.export();
      else void this.save(command === 'saveAs');
    });
    app.platform.files.onWarning?.(message=>app.hud.toast(message,4000));
    this.ready = this.initialize();
  }

  get name(): string { return this.file?.name ?? t('file.untitled'); }
  refreshTitle():void {
    const {name,dirty}=this;
    if(this.lastTitle?.name===name&&this.lastTitle.dirty===dirty)return;
    this.app.platform.files.status(name,dirty);
    this.lastTitle={name,dirty};
  }
  get dirty(): boolean { return this.app.history.state !== this.savedState || this.gridKey() !== this.savedGrid; }
  private gridKey(): string { return `${this.app.settings.grid.enabled}:${this.app.settings.grid.step}:${!!this.app.settings.grid.save}`; }

  changed(): void {
    if (this.switching) return;
    this.refreshTitle();
    window.clearTimeout(this.timer);
    if (!this.dirty) {
      this.due = 0;
      // Выполняется только на границе «изменено → сохранено», не в кадре рисования.
      void this.clearRecovery().catch(error => this.backupError(error));
      return;
    }
    if (!this.due) this.due = performance.now() + 60000;
    this.timer = window.setTimeout(() => { void this.backup(); }, Math.max(0, Math.min(5000, this.due - performance.now())));
  }

  snapshot(objects?:readonly Obj[]): DocumentData {
    const { view, doc, settings } = this.app;
    const entries=objects?[...objects]:[...doc.values()];
    const center = view.toWorld(view.width / view.dpr / 2, view.height / view.dpr / 2);
    const corners=[[0,0],[view.width/view.dpr,0],[view.width/view.dpr,view.height/view.dpr],[0,view.height/view.dpr]].map(([x,y])=>view.toWorld(x,y));
    const emptyBounds=corners.map(p=>({minX:p.x,minY:p.y,maxX:p.x,maxY:p.y})).reduce(bboxUnion);
    return {
      ...(!objects&&this.whiteBackground?{whiteBackground:true}:{}),...(!entries.length?{emptyBounds}:{}),
      ...(this.pdf&&entries.some(isPdfPage)?{pdf:this.pdf}:{}),...(!objects&&this.pdfPaper?{pdfPaper:this.pdfPaper}:{}),
      baseScale:this.baseScale,objects:entries,grid:{...settings.grid},view:{scale:view.scale,rotSteps:view.rotSteps,...center},
    };
  }

  async backup(): Promise<void> {
    window.clearTimeout(this.timer);
    if (!this.dirty || this.switching) return;
    if (this.app.input.drawing || this.busy || this.app.vectorEraser.pending) {
      this.timer = window.setTimeout(() => { void this.backup(); }, 1000);
      return;
    }
    const epoch = this.epoch;
    const data = this.snapshot();
    this.due = 0;
    this.recoveryChain = this.recoveryChain.catch(() => undefined).then(async () => {
      if (epoch !== this.epoch || !this.dirty) return;
      const api = this.app.platform.files;
      const savedAt = new Date().toISOString();
      if (api.beginRecovery) {
        const ticket = await api.beginRecovery(this.name, savedAt);
        try {
          await this.worker.streamRecovery(data, chunk => api.writeChunk!(ticket, chunk));
          if (epoch === this.epoch && this.dirty) await api.finishWrite!(ticket);
          else await api.abortWrite!(ticket);
        } catch (error) { await api.abortWrite!(ticket); throw error; }
      } else {
        const text = await this.worker.run<string>('recovery', data);
        if (epoch === this.epoch && this.dirty) await api.recoveryWrite({ data: text, name: this.name, savedAt });
      }
      this.backupErrorShown = false;
    });
    await this.recoveryChain.catch(error => this.backupError(error));
  }

  private backupError(error: unknown): void {
    if (this.backupErrorShown) return;
    this.backupErrorShown = true;
    this.app.hud.toast(t('file.backupWriteFailure'));
    console.error(error);
  }

  private clearRecovery(): Promise<void> {
    this.epoch++;
    window.clearTimeout(this.timer);
    this.due = 0;
    this.recoveryChain = this.recoveryChain.catch(() => undefined).then(() => this.app.platform.files.recoveryWrite(null));
    return this.recoveryChain;
  }

  save(saveAs = false): Promise<boolean> {
    return this.run(()=>{
      const selected=this.app.selection?.objects;
      return selected?.length?this.saveSelection(selected):this.saveCore(saveAs);
    });
  }
  selectionSnapshot(objects:readonly Obj[]):DocumentData {
    const data=this.snapshot(objects),bounds=objectBounds(objects)!;
    return {...data,standalonePages:!!data.pdf,view:{...data.view,x:(bounds.minX+bounds.maxX)/2,y:(bounds.minY+bounds.maxY)/2}};
  }
  export():Promise<boolean> {
    return this.run(async()=>{
      const selected=this.app.selection?.objects??[],data=selected.length?this.selectionSnapshot(selected):this.snapshot();
      return this.exportData(data,selected.length);
    });
  }
  private async rememberExport({svgVersion,...choice}:ExportChoice,svgOnly:boolean):Promise<void> {
    const format=svgOnly?this.app.settings.export.format:choice.format;
    this.app.settings.export={...choice,format};this.app.settingsChanged();
    if(!svgOnly && choice.format==='svg'){
      this.app.settings.svgVersion=svgVersion;
      try { await this.app.flushSettings({svgVersion}); }
      catch (error) { console.error(error); }
    }
  }
  private async exportData(data:DocumentData,selected:number,svgOnly=false):Promise<boolean> {
    const scope = selected ? 'selection' : 'drawing';
    const {settings}=this.app;
    const previous=this.exportFormats[scope];
    const preferred=previous??preferredExport(this.file?.name,settings.export.format);
    const initial={...settings.export,svgVersion:svgOnly?settings.saveSvgVersion:settings.svgVersion,
      svg:!svgOnly&&(previous==='svgz'||previous==='svg')?{...settings.export.svg,gzip:previous==='svgz'}:settings.export.svg,
      format:preferred==='svgz'?'svg' as const:preferred};
    const pageCount=data.pdf?data.objects.filter(isPdfPage).length:data.pdfPaper?.length??0;
    const pdfPages=this.app.platform.files.annotatedPdf?pageCount:0;
    const original=!selected&&!this.dirty&&this.file&&this.savedBytes!==undefined
      ?{name:this.file.name,bytes:this.savedBytes}:undefined;
    const choice=await chooseExport(data,selected,initial,svgOnly,pdfPages,original);
    if(!choice)return false;
    data={...data,whiteBackground:choice.format==='svg'&&choice.svgWhiteBackground,grid:{...data.grid,save:exportHasGrid(choice,data.grid.enabled,pdfPages)}};
    const {width,height}=exportSize(data);
    const {format}=choice,api=this.app.platform.files;
    if(format==='svg')data={...data,svgVersion:choice.svgVersion,exportOptions:{...choice.svg}};
    if(format==='pdf')data={...data,exportOptions:{...choice.pdf,editable:false,grid:'paths',vectorMasks:true}};
    if(format==='png'||format==='jpg')data={...data,rasterOutput:true};
    if(format==='pdf'&&!api.pdf){
      await this.process(t('file.preparingPdf'), async op => {
        const svg=await op.worker.run<string>('visual',data,op.signal);
        await browserPdf(svg,width,height,op.signal);
      });
      await this.rememberExport(choice,svgOnly);return true;
    }
    const extension=format==='svg'&&choice.svg.gzip?'svgz':format;
    const file = svgOnly ? await api.chooseSave(this.file, true, true, false, extension==='svgz')
      : await api.chooseExport(this.file, extension, !!selected, this.exportTargets[scope]);
    if (!file) return false;
    return this.process(t('file.exporting'), async op => {
      if(data.pdf&&format!=='svg'&&(format!=='pdf'||!api.annotatedPdf)){
        const density=format==='png'||format==='jpg'?choice[format].width/width:Math.min(3,VECTOR_QUALITY[vectorOptions(choice[format]).quality].pixelsPerUnit);
        data=await (await import('./pdf-render.ts')).pdfExportImages(data,density,op.signal);
      }
      let stats:FileWriteStats;
      const hits=format==='svg'||format==='pdf'?this.inkCache.lookup(data):undefined;
      op.worker.ink=hits;
      if(format==='svg')stats=await this.write(file,data,op);
      else{
        let bytes:Uint8Array;
        if(format==='pdf'&&api.annotatedPdf&&(data.pdf||(data.pdfPaper&&choice.pdf.layout==='pages'))){
          const request=await this.pdfRequest(data,choice.pdf.layout,op);
          bytes=await this.nativePdf(op,id=>api.annotatedPdf!(request,id));
        }else{
          const svg=await op.worker.run<string>('visual',data,op.signal);
          bytes=format==='pdf'?await this.nativePdf(op,id=>api.pdf!(svg,width,height,id))
            :await rasterExport(svg,width,height,choice[format].width,format,choice.jpg.quality,op.signal);
        }
        if(format==='png')bytes=await op.worker.run<Uint8Array>('png',{bytes,level:choice.png.compression},op.signal);
        op.seal();await api.writeBinary(file,bytes);
        stats={bytes:bytes.byteLength};
      }
      // У экспорта выделения без новых контуров сохраняем кэш всего листа.
      if(op.worker.ink&&op.worker.ink!==hits)this.inkCache.remember(data,op.worker.ink);
      if (!svgOnly) {
        this.exportTargets[scope] = file;
        this.exportFormats[scope] = extension;
        if (this.file) await this.persistExport(this.file, !!selected, file);
      }
      this.lastWrite={...stats,name:file.name,action:'export'};
      await this.rememberExport(choice,svgOnly);this.app.hud.toast(t('file.exported', {name:file.name}));return true;
    });
  }

  private async pdfRequest(data:DocumentData,layout:'pages'|'sheet',op:FileProcessing):Promise<PdfExportRequest|PdfPaperExport> {
    const ordered=[...data.objects].sort((a,b)=>a.z-b.z);
    const annotations={...data,pdf:undefined,pdfPaper:undefined,grid:{...data.grid,enabled:false,save:false}};
    const layers=async(objects:Obj[],exportBounds:BBox):Promise<PdfLayer[]>=>{
      const groups:Obj[][]=[];let ordinary:Obj[]|null=null;
      for(const o of objects){
        if(isPdfPage(o)){ordinary=null;continue;}
        if(usesMultiply(o)){groups.push([o]);ordinary=null;continue;}
        if(!ordinary){ordinary=[];groups.push(ordinary);}
        ordinary.push(o);
      }
      const result:PdfLayer[]=[];
      for(const group of groups)result.push({z:group[0].z,multiply:usesMultiply(group[0]),svg:await op.worker.run<string>('visual',{...annotations,objects:group,exportBounds},op.signal)});
      return result;
    };
    if(data.pdfPaper){
      const paper:PdfPaperExport['paper']=[];
      for(const p of data.pdfPaper){
        const inside=ordered.filter(o=>bboxIntersects(o.bbox,p.area));
        paper.push({...p,layers:await layers(inside,p.area)});
      }
      return {paper};
    }
    const pages=ordered.filter(isPdfPage).sort((a,b)=>a.pdfPage.index-b.pdfPage.index);
    const bounds=exportSize(data);
    const request:PdfExportRequest={source:data.pdf!,layout,bounds,pages:pages.map(o=>({
      page:o.pdfPage,x:o.ox,y:o.oy,width:o.width,height:o.height,matrix:objectMatrix(o),z:o.z,
      area:matBBox(objectMatrix(o),localBounds(o)),clip:o.clip,erasures:flatErasures(o.erasures),
    }))};
    if(layout==='sheet'){
      request.grid=data.grid.enabled&&data.grid.save?{step:data.grid.step}:undefined;
      request.layers=await layers(ordered,{minX:bounds.x,minY:bounds.y,maxX:bounds.x+bounds.width,maxY:bounds.y+bounds.height});
    }else for(const p of request.pages){
      const area=p.area!;
      const inside=ordered.filter(o=>(!isPdfPage(o)||o.pdfPage.index===p.page.index)&&bboxIntersects(o.bbox,area));
      p.layers=await layers(inside,area);
    }
    return request;
  }
  private async saveSelection(objects:readonly Obj[]):Promise<boolean> {
    return this.exportData(this.selectionSnapshot(objects),objects.length,true);
  }
  private async saveCore(saveAs: boolean): Promise<boolean> {
    this.app.input.finishCurrent();
    const target = await this.app.platform.files.chooseSave(this.file, saveAs, false, this.whiteBackground);
    if (!target) return false;
    const {whiteBackground=this.whiteBackground,...file}=target;
    const state = this.app.history.state, grid = this.gridKey();
    const data = {...this.snapshot(),whiteBackground,svgVersion:this.app.settings.saveSvgVersion};
    const stats=await this.process(t('file.saving'), op=>this.write(file,data,op));
    this.lastWrite={...stats,name:file.name,action:'save'};
    this.savedBytes=stats.bytes;
    if (!this.file) {
      for (const scope of ['drawing', 'selection'] as const) {
        const target = this.exportTargets[scope];
        if (target) await this.persistExport(file, scope === 'selection', target);
      }
    } else if (this.file.handle !== file.handle) {
      this.exportTargets = {};
      this.exportFormats = await this.readExportFormats(file);
    }
    this.file = file;
    this.whiteBackground = whiteBackground;
    this.savedState = state; this.savedGrid = grid;
    if (this.dirty) this.changed();
    else await this.clearRecovery();
    await this.rememberFile(file,'save');
    this.app.hud.toast(this.dirty ? t('file.savedWithNewChanges') : t('file.saved', {name:file.name}));
    return true;
  }
  private async write(file:FileRef,data:DocumentData,op:FileProcessing):Promise<FileWriteStats> {
    const api = this.app.platform.files;
    const format=workingFormat(file.name);
    if(format==='phaint'||format==='svgz'){
      const request=format==='phaint'?{...data,pngCache:this.pngCache}:data;
      const {bytes,processing,pngCache}=await op.worker.run<{bytes:Uint8Array;processing?:FileWriteStats['processing'];pngCache?:PhaintPngCache}>(format,request,op.signal);
      op.seal();await api.writeBinary(file,bytes);
      // До успешной записи прежний кэш остаётся пригодным даже при отмене Worker.
      if(pngCache)this.pngCache=pngCache;
      return {bytes:bytes.byteLength,processing};
    }
    if (api.beginWrite) {
      const ticket = await api.beginWrite(file);
      try {
        const stats=await op.worker.streamSvg(data, chunk => api.writeChunk!(ticket, chunk),op.signal);
        op.seal();await api.finishWrite!(ticket);
        return stats;
      } catch (error) {
        await api.abortWrite!(ticket);
        throw error;
      }
    } else {
      const {text,stats} = await op.worker.run<SvgFileResult>('svg-file', data,op.signal);
      op.seal();await api.write(file, text);
      return stats;
    }
  }

  private async readExportFormats(file: FileRef): Promise<ExportFormats> {
    try { return await this.app.platform.files.exportFormats?.(file) ?? {}; }
    catch (error) { console.warn(t('debug.exportFormats'), error); return {}; }
  }

  private async persistExport(source: FileRef, selected: boolean, target: FileRef): Promise<void> {
    try { await this.app.platform.files.rememberExport?.(source, selected, target); }
    catch (error) { console.warn(t('debug.exportPath'), error); }
  }

  private async rememberFile(file:FileRef,action:'open'|'save'):Promise<void> {
    // Ошибка вспомогательной истории не превращает удачное сохранение в неудачное.
    try{await this.app.platform.files.remember?.({handle:file.handle,name:file.name},action);}catch(error){console.warn(t('debug.recentFile',{error:String(error)}));}
  }

  open(recent=false,initial?:FileRef): Promise<boolean> {
    return this.run(async () => {
      const api=this.app.platform.files;let file:OpenFile|null;
      if(initial&&api.read)file=await api.read(initial);
      else if(recent){
        if(!api.recent||!api.read){this.app.hud.toast(t('file.useCmdOToChooseAFileIn'));return false;}
        const ref=await api.recent();
        if(!ref){this.app.hud.toast(t('file.noRecentFileYetOpenOrSaveA'));return false;}
        if(api.reserve&&!await api.reserve(ref))return false;
        // Выбор файла фиксируем до сохранения текущего, содержимое читаем после:
        // Cmd+R того же документа не должен вернуть старую версию сразу после Cmd+S.
        if(!await this.canLeave())return false;
        file=await api.read(ref);
      }else file=await api.open();
      if (!file) return false;
      const pdfMode=file.type==='pdf'?await choosePdfMode(file.name):undefined;
      if(pdfMode===null)return false;
      const { view, settings } = this.app;
      // Сначала читаем и проверяем новый файл. При ошибке текущий рисунок остаётся на месте.
      const w=view.width/view.dpr,h=view.height/view.dpr;
      const decode=(file:OpenFile)=>this.process(t('file.openingFile'), async op=>{
        let data:OpenedDocument;
        if(file.type==='pdf'){
          if(pdfMode==='originals')data=await openPdfObjects(file.bytes,settings.grid,w,h,op);
          else{
            const {openPdf}=await import('./pdf-render.ts');
            data=await openPdf(file.bytes,file.name,settings.grid,w,h,text=>op.update(text),op.signal);
          }
        }else if(file.type==='image')data=await openImage(file.bytes,file.mime,settings.grid,w,h,op.signal);
        else if(file.type==='phaint'){
          data=await op.worker.run<OpenedDocument>('open-phaint',file.bytes,op.signal);
          if(data.pdf&&data.objects.some(o=>o.kind==='image'&&o.pdfPage&&!o.source)){
            const {restorePdfThumbnails}=await import('./pdf-render.ts');
            await restorePdfThumbnails(data,text=>op.update(text),op.signal);
          }
          await sanitizeSvgObjects(data.objects,op.signal);
        }else{
          const text=file.type==='svgz'?await op.worker.run<string>('open-svgz',file.bytes,op.signal):file.text;
          data=await openSvg(text,op.worker,settings.grid,w,h,{signal:op.signal});
        }
        await prepareObjects(data.objects,op.signal);
        return data;
      });
      let data:OpenedDocument|null=await decode(file);
      if(!recent&&this.dirty){
        if(!await this.canLeave())return false;
        // Cmd+O мог открыть тот же файл, который мы только что сохранили.
        // Новая ссылка получит и актуальную отметку для следующего Cmd+S.
        const target={handle:file.handle,name:file.name};
        if(!this.dirty&&workingFormat(file.name)&&api.read&&await api.changedOnDisk?.(target)){
          data=null;
          file=await api.read(target);
          data=await decode(file);
        }
      }
      await this.clearRecovery();
      const ref = {handle:file.handle,name:file.name};
      this.replace(data, ref, false);
      this.savedBytes='bytes' in file?file.bytes.byteLength:utf8Size(file.text);
      if((workingFormat(file.name)||pdfMode==='originals')&&data.objects.length>1)this.app.renderer.presentTogether();
      this.exportFormats = await this.readExportFormats(ref);
      await this.rememberFile(file,'open');
      return true;
    }, true);
  }

  newDocument(): Promise<boolean> {
    return this.run(async () => {
      if (!await this.canLeave()) return false;
      await this.clearRecovery();
      const v = this.app.view;
      this.replace({ objects: [], grid: { ...this.app.settings.grid, save:true }, view: { scale: 1, rotSteps: 0, x: v.width / v.dpr / 2, y: v.height / v.dpr / 2 } }, null, false);
      return true;
    }, true);
  }

  async close(): Promise<void> {
    if (this.closePending) return;
    this.closePending = true;
    let ready = false;
    try {
      await this.ready;
      if (this.active) await this.active;
      ready = await this.run(async () => {
        if (!await this.canLeave()) return false;
        await this.clearRecovery();
        await this.app.flushSettings();
        this.app.platform.files.closeReady();
        return true;
      }, true);
    } finally {
      this.closePending = false;
      if (!ready) this.app.platform.files.closeReady(false);
    }
  }

  private async canLeave(): Promise<boolean> {
    if (!this.dirty) return true;
    const choice = await this.app.platform.files.confirmUnsaved(this.name);
    if (choice === 'cancel') return false;
    if (choice === 'save') return this.saveCore(false);
    return true;
  }

  private async process<T>(label:string,fn:(op:FileProcessing)=>Promise<T>):Promise<T> {
    this.app.hud.clearToast();
    const op=new FileProcessing(label);this.processing=op;
    try { const result=await fn(op);checkCancelled(op.signal);return result; }
    catch(error){if(op.signal.aborted)throw op.signal.reason;throw error;}
    finally {op.close();this.processing=null;}
  }

  private async nativePdf(op:FileProcessing,fn:(id:string)=>Promise<Uint8Array>):Promise<Uint8Array> {
    checkCancelled(op.signal);
    const id=crypto.randomUUID();let stopped:Promise<void>|undefined;
    const abort=()=>{stopped=this.app.platform.files.cancelPdf?.(id).catch(()=>undefined);};
    op.signal.addEventListener('abort',abort,{once:true});
    try{return await abortable(fn(id),op.signal);}
    finally{op.signal.removeEventListener('abort',abort);await stopped;}
  }

  private run(fn: () => Promise<boolean>, freeze = false): Promise<boolean> {
    if (this.busy || this.initializing) return Promise.resolve(false);
    this.busy = true;
    this.app.input.finishCurrent();
    if (freeze) {
      this.app.input.blocked = true;
      document.getElementById('ui')!.inert = true;
    }
    const task = (async () => {
      try {
        if(this.app.vectorEraser.pending)await this.app.vectorEraser.settle();
        return await fn();
      }
      catch (error) {
        if (isCancelled(error)) { this.app.hud.toast(t('file.operationCanceled')); return false; }
        const message = (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
        await this.app.platform.files.error(message);
        return false;
      }
      finally {
        this.app.platform.files.finished?.(this.file);
        this.busy = false; this.app.input.blocked = false; this.active = null;
        document.getElementById('ui')!.inert = false;
        this.refreshTitle();
      }
    })();
    this.active = task;
    return task;
  }

  private replace(data: OpenedDocument, file: FileRef | null, recovered: boolean): void {
    this.switching = true;
    try {
      this.generation++;
      this.exportFormats = {};
      this.exportTargets = {};
      this.pdfView?.dispose();this.pdfView=null;this.pdf=data.pdf;this.pdfPaper=data.pdfPaper;
      this.baseScale=data.baseScale??1;
      this.whiteBackground=data.whiteBackground===true;
      this.app.history.clear();
      Object.assign(this.app.settings.grid, {save:false}, data.grid);
      this.app.view.restore(data.view);
      this.file = file;
      this.savedBytes=undefined;
      this.pngCache=data.pngCache??new Map();
      this.inkCache=new InkCache();
      this.savedState = recovered ? -1 : this.app.history.state;
      this.savedGrid = this.gridKey();
      this.app.doc.replace(data.objects);
      if(this.pdf)this.pdfView=new PdfView(this.app,this.pdf);
      this.app.panels.background.sync();
      this.app.onViewChanged();
    } finally { this.switching = false; }
    this.refreshTitle();
    if (recovered) this.changed();
  }

  private async initialize(): Promise<void> {
    this.app.input.blocked = true;
    let initial: FileRef|null|undefined;
    try {
      const recovery: RecoveryFile | null = await this.app.platform.files.recoveryRead();
      if (recovery) {
        if (await this.app.platform.files.confirmRecovery(recovery.name)) {
          const data = await this.process(t('file.restoringDrawing'), async op => {
            const data=await op.worker.run<DocumentData>('decode',recovery.data,op.signal);
            await sanitizeSvgObjects(data.objects,op.signal);
            await prepareObjects(data.objects,op.signal);return data;
          });
          this.replace(data, null, true);
          this.app.hud.toast(t('file.restoredDrawing'));
        } else await this.clearRecovery();
      }
    } catch (error) {
      // После ошибки пустое окно не должно удалить исходную копию при закрытии
      // или перезаписать её при следующем рисовании.
      await this.app.platform.files.deferRecovery?.();
      if(isCancelled(error))this.app.hud.toast(t('file.recoveryDeferred'));
      else await this.app.platform.files.error(t('file.readBackup', {error:String(error)}));
    }
    try {
      initial=await this.app.platform.files.initialFile?.();
    } catch(error) {
      this.app.platform.files.finished?.(this.file);
      await this.app.platform.files.error(error instanceof Error?error.message:String(error));
    } finally {
      this.initializing = false;
      this.app.input.blocked = false;
      this.refreshTitle();
    }
    if(initial)await this.open(false,initial);
  }
}
