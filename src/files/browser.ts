// Браузерный вариант: SVG/картинки/PDF, скачивание файлов, резервная копия в IndexedDB.
import { languages, multilingual, type Language, t } from '../core/language.ts';
import type { FileApi, RecoveryFile, UnsavedChoice } from './api.ts';
import { imageTypes } from './binary.ts';
import { exportName, repeatExportName, workingName,workingFormat } from './names.ts';
import { MAX_FILE_BYTES } from './codec.ts';
import { h } from '../ui/dom.ts';

async function recovery(write: boolean, value?: RecoveryFile | null): Promise<RecoveryFile | null> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('phaint.documents', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('recovery');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('recovery', write ? 'readwrite' : 'readonly');
      const store = tx.objectStore('recovery');
      const req = write ? (value ? store.put(value, 'current') : store.delete('current')) : store.get('current');
      tx.oncomplete = () => resolve(write ? null : req.result ?? null);
      tx.onabort = tx.onerror = () => reject(tx.error ?? new Error(t('file.couldNotWriteTheBackup')));
    });
  } finally { db.close(); }
}

function choose(message: string, labels: string[], cancellable=true): Promise<number> {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'file-dialog';
    const p = document.createElement('p'); p.textContent = message; dialog.append(p);
    const finish = (i: number): void => { dialog.close(); dialog.remove(); resolve(i); };
    labels.forEach((label, i) => {
      const button = document.createElement('button'); button.className = 'btn'; button.textContent = label;
      button.autofocus = i === 0;
      button.onclick = () => finish(i); dialog.append(button);
    });
    dialog.oncancel = event => { event.preventDefault(); if(cancellable)finish(labels.length - 1); };
    document.body.append(dialog); dialog.showModal();
  });
}

export async function chooseBrowserLanguage():Promise<Language> {
  const chosen=await choose(multilingual('startup.choose',' / '), languages.map(item=>item.name), false);
  return languages[chosen].code;
}

export function browserFiles(): FileApi {
  let dirty = false;
  window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  return {
    open: () => new Promise((resolve, reject) => {
      const input = document.createElement('input'); input.type = 'file'; input.accept = '.phaint,.svg,.svgz,.pdf,'+Object.keys(imageTypes).map(s=>'.'+s).join(',');
      input.onchange = () => {
        const file = input.files?.[0];
        if (!file) { resolve(null); return; }
        if(file.size>MAX_FILE_BYTES){reject(new Error(t('file.theFileIsLargerThan256Mb')));return;}
        const extension=file.name.split('.').pop()!.toLowerCase(),ref={name:file.name,handle:crypto.randomUUID()};
        if(extension==='svg')void file.text().then(text=>resolve({...ref,type:'svg',text}),reject);
        else if(extension==='phaint'||extension==='svgz')void file.arrayBuffer().then(buffer=>resolve({...ref,type:extension,bytes:new Uint8Array(buffer)}),reject);
        else void file.arrayBuffer().then(buffer=>resolve({...ref,type:extension==='pdf'?'pdf':'image',mime:extension==='pdf'?'application/pdf':imageTypes[extension],bytes:new Uint8Array(buffer)}),reject);
      };
      input.oncancel = () => resolve(null);
      input.click();
    }),
    chooseSave: async (current, saveAs, selection, whiteBackground=false,gzip=false) => {
      if (current && !saveAs&&!selection&&workingFormat(current.name)) return current;
      const svg=gzip?'svgz':'svg';
      const name=h('input',{type:'text',required:true,value:selection?exportName(current?.name,svg,true):workingName(current?.name)});
      const format=h('select',{},...['phaint','svg','svgz'].map(ext=>h('option',{value:ext},ext==='phaint'?'Phaint':ext.toUpperCase())));
      format.value=workingFormat(name.value)!;
      format.onchange=()=>{name.value=name.value.replace(/\.(phaint|svgz?)$/i,'')+'.'+format.value;};
      name.oninput=()=>{if(!selection)format.value=workingFormat(name.value)??format.value;};
      const background=h('input',{type:'checkbox',checked:whiteBackground});
      const form=h('form',{method:'dialog'},h('label',{},t('file.fileName'),name),
        !selection&&h('label',{},t('file.format'),format),
        !selection&&h('label',{},background,t('file.saveWhiteBackground')),
        h('button',{class:'btn',type:'button',onclick:()=>dialog.close()},t('settings.cancel')),
        h('button',{class:'btn',type:'submit',value:'save'},t('settings.save')));
      const dialog=h('dialog',{class:'file-dialog svg-save-dialog','aria-label':t('file.saveDrawing')},form);
      return new Promise(resolve=>{
        dialog.onclose=()=>{
          const text=name.value.trim();dialog.remove();
          const ext=selection?svg:format.value;
          resolve(dialog.returnValue==='save'&&text?{handle:crypto.randomUUID(),name:text.toLowerCase().endsWith('.'+ext)?text:text+'.'+ext,whiteBackground:background.checked}:null);
        };
        document.body.append(dialog);dialog.showModal();name.select();
      });
    },
    write: async (file, text) => {
      const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
      const a = document.createElement('a'); a.href = url; a.download = file.name; a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    },
    chooseExport: async (current, format, selection, previous) => {
      const suggested = previous && repeatExportName(previous.name, format);
      let name=window.prompt(t('file.fileName'),suggested || exportName(current?.name,format,selection))?.trim();
      if(!name)return null;
      if(!name.toLowerCase().endsWith(`.${format}`))name+=`.${format}`;
      return {handle:crypto.randomUUID(),name};
    },
    writeBinary: async (file, bytes) => {
      const url=URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
      const a=document.createElement('a');a.href=url;a.download=file.name;a.click();
      window.setTimeout(()=>URL.revokeObjectURL(url),30000);
    },
    confirmUnsaved: async name => (['save', 'discard', 'cancel'] as UnsavedChoice[])[await choose(t('file.saveChanges', {name}), [t('settings.save'), t('file.donTSave'), t('settings.cancel')])],
    recoveryRead: () => recovery(false),
    recoveryWrite: async file => { await recovery(true, file); },
    confirmRecovery: async file => (await choose(t('file.restoreSession', {name:file.name}), [t('file.restore'), t('file.startWithABlankCanvas')])) === 0,
    status: (name, changed) => { dirty = changed; document.title = `${name}${dirty ? ' •' : ''} — Phaint`; },
    error: async message => { await choose(message, [t('file.ok')]); },
    onCommand: () => undefined,
    closeReady: () => undefined,
  };
}
