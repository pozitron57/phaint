// Мост между страницей и главным процессом. Страница видит только window.phaintNative
// (см. src/platform.ts) и не имеет доступа к Node.
import { contextBridge, ipcRenderer } from 'electron';
import type { SharedSettings } from '../src/core/settings.ts';
import type { FileApi } from '../src/files/api.ts';
import type { ImageTextSource } from '../src/platform.ts';

const files: FileApi = {
  open: () => ipcRenderer.invoke('files:open'),
  initialFile:()=>ipcRenderer.invoke('files:initial'),
  recent:()=>ipcRenderer.invoke('files:recent'),
  reserve:file=>ipcRenderer.invoke('files:reserve',file),
  finished:current=>ipcRenderer.send('files:finished',current),
  onWarning:cb=>{ipcRenderer.on('files:warning',(_event,message:string)=>cb(message));},
  read:file=>ipcRenderer.invoke('files:read',file),
  changedOnDisk:file=>ipcRenderer.invoke('files:changed-on-disk',file),
  remember:(file,action)=>ipcRenderer.invoke('files:remember',file,action),
  chooseSave: (current, saveAs, selection, whiteBackground, gzip) => ipcRenderer.invoke('files:choose-save', current, saveAs, selection, whiteBackground, gzip),
  chooseExport: (current, format, selection, previous) => ipcRenderer.invoke('files:choose-export', current, format, selection, previous),
  exportFormats: current => ipcRenderer.invoke('files:export-formats', current),
  rememberExport: (current, selected, target) => ipcRenderer.invoke('files:remember-export', current, selected, target),
  writeBinary: (file, bytes) => ipcRenderer.invoke('files:write-binary', file, bytes),
  pdf: (svg, width, height, job) => ipcRenderer.invoke('files:pdf', svg, width, height, job),
  annotatedPdf:(request, job)=>ipcRenderer.invoke('files:annotated-pdf',request,job),
  cancelPdf:job=>ipcRenderer.invoke('files:cancel-pdf',job),
  write: (file, text) => ipcRenderer.invoke('files:write', file, text),
  beginWrite: file => ipcRenderer.invoke('files:write-begin', file),
  writeChunk: (ticket, chunk) => ipcRenderer.invoke('files:write-chunk', ticket, chunk),
  finishWrite: ticket => ipcRenderer.invoke('files:write-finish', ticket),
  abortWrite: ticket => ipcRenderer.invoke('files:write-abort', ticket),
  beginRecovery: (name, savedAt) => ipcRenderer.invoke('files:recovery-begin', name, savedAt),
  confirmUnsaved: name => ipcRenderer.invoke('files:confirm-unsaved', name),
  recoveryRead: () => ipcRenderer.invoke('files:recovery-read'),
  deferRecovery:()=>ipcRenderer.invoke('files:recovery-defer'),
  recoveryWrite: file => ipcRenderer.invoke('files:recovery-write', file),
  confirmRecovery: name => ipcRenderer.invoke('files:confirm-recovery', name),
  status: (name, dirty) => ipcRenderer.send('files:status', name, dirty),
  error: message => ipcRenderer.invoke('files:error', message),
  onCommand: cb => { ipcRenderer.on('files:command', (_event, command) => cb(command)); },
  closeReady: (ready = true) => ipcRenderer.send('files:close-ready', ready),
};

contextBridge.exposeInMainWorld('phaintNative', {
  appAction:(command:string)=>ipcRenderer.send('app:action',command),
  onAction:(cb:(id:string)=>void)=>{ipcRenderer.on('shortcuts:action',(_event,id)=>cb(id));},
  updateShortcuts:(keys:Record<string,string[]>)=>ipcRenderer.send('shortcuts:update',keys),
  readClipboardSvg:()=>ipcRenderer.invoke('clipboard:svg-read'),
  writeClipboardSvg:(svg:string)=>ipcRenderer.invoke('clipboard:svg-write',svg),
  clipboardCopy:(pending:boolean)=>ipcRenderer.send('clipboard:copy',pending),
  copyImageText:(job:number,image:ImageTextSource)=>ipcRenderer.invoke('clipboard:image-text',job,image),
  cancelImageText:(job:number)=>ipcRenderer.send('clipboard:image-text-cancel',job),
  onEdit:(cb:(command:'copy'|'paste'|'cut')=>void)=>{ipcRenderer.on('edit:command',(_event,command)=>cb(command));},
  editText:(command:'copy'|'paste'|'cut')=>{ipcRenderer.send('edit:text',command);},
  files,
  refreshCursor: () => ipcRenderer.send('window:refresh-cursor'),
  clipboardImage: () => ipcRenderer.invoke('clipboard:image'),
  testKeys:(action:string,data:unknown={}):Promise<unknown>=>ipcRenderer.invoke('test:keys',action,data),
  testClipboard:():Promise<unknown>=>ipcRenderer.invoke('test:clipboard'),
  testWindows:(action:string,data:unknown={}):Promise<unknown>=>ipcRenderer.invoke('test:windows',action,data),
  testFiles: (action: string, data: unknown = {}): Promise<unknown> => ipcRenderer.invoke('test:files', action, data),
  loadSettings: (): Promise<unknown> => ipcRenderer.invoke('settings:load'),
  onSharedSettings: (cb:(value:SharedSettings)=>void) => { ipcRenderer.on('settings:shared', (_event, value) => cb(value)); },
  saveSettings: (data: unknown, shared?:SharedSettings): Promise<void> => ipcRenderer.invoke('settings:save', data, shared),
  toggleFullscreen: (): Promise<void> => ipcRenderer.invoke('window:toggle-fullscreen'),
  isFullscreen: (): Promise<boolean> => ipcRenderer.invoke('window:is-fullscreen'),
  onFullscreen: (cb: (on: boolean) => void): void => {
    ipcRenderer.on('window:fullscreen', (_event, on: boolean) => cb(on));
  },
  onSelectAll:(cb:()=>void):void=>{ipcRenderer.on('edit:select-all',()=>cb());},
  /** Что система прислала за последний штрих пера (нативный модуль); null, если модуля нет. */
  tabletStats: (): Promise<Record<string, number> | null> => ipcRenderer.invoke('native:tablet-stats'),
  /** Только в режиме проверки: сохранить снимок окна или его части (экранные px), вернуть путь к файлу. */
  shot: (name: string, rect?: { x: number; y: number; width: number; height: number }): Promise<string | null> =>
    ipcRenderer.invoke('test:shot', name, rect),
  /** Только в режиме проверки: состояние окна (полный экран, размеры, нативный модуль). */
  windowInfo: (): Promise<unknown> => ipcRenderer.invoke('test:window'),
});
