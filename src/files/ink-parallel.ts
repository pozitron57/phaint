// Подготовка независимых контуров D/F одновременно с картинками. Слои, группы,
// обрезку и маски собирает прежний проход по документу в порядке z.
import type { StrokeObj } from '../core/types.ts';
import type { DocumentData } from './codec.ts';
import type { IndexedInk } from './ink-cache.ts';
import { inkOptions, matrixScale } from './export-options.ts';
import { INK_FIT_POINTS, type InkPath } from './ink-export.ts';

export type InkPaths = ReadonlyMap<StrokeObj,InkPath>;
export interface InkBatch {
  strokes:StrokeObj[];
  options:ReturnType<typeof inkOptions>;
  scale:number;
}

// Ограничиваем объём одновременно хранимых строк и число копий осей.
// Суммарно все точки обязаны помещаться в единый бюджет аппроксимации.
const MAX_POINTS=Math.min(128000,INK_FIT_POINTS);
const BATCH_POINTS=1200;

export async function prepareInk(data:DocumentData,cache?:IndexedInk):Promise<InkPaths|undefined> {
  const opt=data.exportOptions;
  if(typeof Worker==='undefined'||data.rasterOutput||!opt||(data.objects.length<96&&!cache?.size)||
    (opt.inkMode===undefined&&opt.inkTolerance===undefined&&opt.inkWidth===undefined))return;
  const options=inkOptions(opt),scale=matrixScale(data.exportArea?.matrix);
  const available=Math.min(5,(navigator.hardwareConcurrency||4)-2);
  if(available<2||options.inkTolerance/Math.max(1,scale)<.0001)return;

  const strokes:StrokeObj[]=[],paths=new Map<StrokeObj,InkPath>();
  let points=0,total=0;
  for(let i=0;i<data.objects.length;i++){
    const o=data.objects[i];
    if(o.kind!=='stroke'||o.shape||o.marker)continue;
    const size=o.pts.length/3;
    total+=size;
    if(total>MAX_POINTS||strokes.length+paths.size>=8192)return;
    // Пунктир может развернуть короткую ось в тысячи частей. Не копируем
    // такие контуры и произвольно длинные маски в дополнительные потоки.
    if(o.dash||o.erasures?.length||size>BATCH_POINTS)continue;
    const hit=cache?.get(i);
    if(hit){paths.set(o,hit);continue;}
    strokes.push(o);
    points+=size;
  }
  const count=Math.min(available,Math.floor(points/(options.inkMode==='pressure'?1500:5000)));
  if(count<2||strokes.length<96)return paths.size?paths:undefined;

  const workers:Worker[]=[];
  // Готовый поток сам забирает следующую порцию. Одинаковое число точек
  // на прямой и в тесных петлях даёт очень разную нагрузку.
  let next=0;
  const run=(worker:Worker)=>new Promise<void>((resolve,reject)=>{
    worker.onerror=event=>{event.preventDefault();reject();};
    worker.onmessageerror=()=>reject();
    const send=()=>{
      if(next===strokes.length){resolve();return;}
      const start=next;
      let n=0;
      while(next<strokes.length&&n<BATCH_POINTS&&next-start<128)n+=strokes[next++].pts.length/3;
      const batch=strokes.slice(start,next);
      worker.onmessage=({data}:MessageEvent<InkPath[]>)=>{
        if(!Array.isArray(data)||data.length!==batch.length){reject();return;}
        for(let i=0;i<batch.length;i++)paths.set(batch[i],data[i]);
        send();
      };
      try{worker.postMessage({strokes:batch,options,scale} satisfies InkBatch);}
      catch(error){reject(error);}
    };
    send();
  });
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    for(let i=0;i<count;i++)workers.push(new Worker('./ink-worker.js'));
    const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(reject,30000);});
    await Promise.race([Promise.all(workers.map(run)),timeout]);
    if(cache){
      // В окно возвращаем не более 2 млн знаков путей одного снимка.
      let left=2_000_000;
      for(const path of cache.values())left-=path.d.length;
      for(let i=0;i<data.objects.length;i++){
        if(cache.has(i))continue;
        const o=data.objects[i],path=o.kind==='stroke'&&paths.get(o);
        if(!path)continue;
        left-=path.d.length;
        if(left<0)break;
        cache.set(i,path);
      }
    }
    return paths;
  }catch{
    // Если браузер запрещает вложенные Worker или поток не загрузился,
    // пересчитываем весь набор в потоке документа с теми же параметрами.
    return;
  }finally{
    clearTimeout(timer);
    for(const worker of workers)worker.terminate();
  }
}
