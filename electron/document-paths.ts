// Окно удерживает текущий файл и все цели незавершённой операции. Например, Cmd+O
// может вызвать «Сохранить как» до замены документа. Пути не передаются рендереру.
import { realpath, stat } from 'node:fs/promises';
import { basename, dirname, extname, resolve } from 'node:path';
import { imageTypes } from '../src/files/binary.ts';
import { workingFormat } from '../src/files/names.ts';

/** При явном выборе Phaint из Finder доступны те же форматы, что в Cmd+O. */
export function canOpen(path:string):boolean {
  const ext=extname(path).slice(1).toLowerCase();
  return !!workingFormat(path)||ext==='pdf'||Object.hasOwn(imageTypes,ext);
}

export function launchPaths(args: readonly string[], cwd: string): string[] {
  return args.filter(arg=>!arg.startsWith('-')&&canOpen(arg)).map(arg=>resolve(cwd,arg));
}

export async function documentPath(path:string) {
  // Имя остаётся занятым и после атомарной замены. На диске с учётом регистра
  // разные имена не склеиваем. dev+ino распознаёт и жёсткие ссылки.
  const [canonical, file]=await Promise.all([
    realpath(path).catch(async()=>resolve(await realpath(dirname(path)).catch(()=>dirname(path)),basename(path))),
    stat(path,{bigint:true}).catch(()=>null),
  ]);
  return {path,canonical,id:file?`${file.dev}:${file.ino}`:null};
}
type DocumentPath=Awaited<ReturnType<typeof documentPath>>;

export class DocumentPaths<T> {
  private paths=new Map<T,Map<string,DocumentPath>>();

  // Между проверкой и резервированием не должно быть await, включая первое
  // открытие из Finder, когда окна для документа ещё нет.
  owner(file:DocumentPath):T|undefined {
    for(const [win,paths] of this.paths) {
      for(const other of paths.values()) {
        if(other.path===file.path||other.canonical===file.canonical||file.id&&other.id===file.id)return win;
      }
    }
  }

  reserve(win:T,file:DocumentPath):void {
    let paths=this.paths.get(win);
    if(!paths)this.paths.set(win,paths=new Map());
    paths.set(file.path,file);
  }

  finish(win:T,current?:string):void {
    const paths=this.paths.get(win);
    if(!paths)return;
    for(const path of paths.keys())if(path!==current)paths.delete(path);
    if(!paths.size)this.paths.delete(win);
  }
}
