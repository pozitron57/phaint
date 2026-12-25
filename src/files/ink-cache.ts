// Один набор путей для повторного экспорта страницы в SVG и PDF. В окне
// проверяем тождество неизменяемых объектов, в Worker посылаем индексы снимка.
import type { StrokeObj } from '../core/types.ts';
import type { DocumentData } from './codec.ts';
import type { InkPath } from './ink-export.ts';
import { inkOptions, matrixScale } from './export-options.ts';

export type IndexedInk = Map<number,InkPath>;

function key(data:DocumentData):string {
  return JSON.stringify([inkOptions(data.exportOptions),matrixScale(data.exportArea?.matrix)]);
}

export class InkCache {
  private settings='';
  private paths=new WeakMap<StrokeObj,InkPath>();

  lookup(data:DocumentData):IndexedInk|undefined {
    // Страницы PDF могут печататься несколькими слоями с другими индексами.
    if(data.pdf||data.pdfPaper||!data.exportOptions||data.objects.length>8192)return;
    const hits:IndexedInk=new Map();
    if(this.settings===key(data))data.objects.forEach((o,i)=>{
      const path=o.kind==='stroke'&&this.paths.get(o);
      if(path)hits.set(i,path);
    });
    return hits;
  }

  remember(data:DocumentData,ink:IndexedInk):void {
    if(!ink.size)return;
    this.settings=key(data);
    this.paths=new WeakMap();
    for(const [i,path] of ink){
      const o=data.objects[i];
      if(o.kind==='stroke')this.paths.set(o,path);
    }
  }
}
