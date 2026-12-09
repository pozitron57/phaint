// Завершение стирания внешних контуров. Во время расчёта на холсте уже
// видна точная маска. Сбой Worker оставляет её обычной маской документа.
import type { History } from '../core/history.ts';
import type { Obj, VectorObj } from '../core/types.ts';
import { applyCut, type VectorCut } from '../core/vector-erase.ts';
import { DocumentWorker } from '../files/worker-client.ts';

export interface ErasedVector { original:VectorObj; masked:VectorObj }

export class VectorEraser {
  private worker=new DocumentWorker('./eraser-worker.js');
  private jobs=new Set<Promise<void>>();
  private resolved=new WeakMap<Obj,Obj|null>();
  private drawing=false;
  private waiting:Array<()=>void>=[];

  get pending():boolean {return this.jobs.size>0;}
  async settle():Promise<void>{while(this.pending)await Promise.all(this.jobs);}

  /** Для Cmd+C/X важен снимок на момент команды, даже если выделение уже изменилось. */
  async resolveSnapshot(objects:readonly Obj[]):Promise<Obj[]> {
    await this.settle();
    return objects.flatMap(o=>this.resolved.has(o)?this.resolved.get(o)??[]:o);
  }

  drawingChanged(on:boolean):void {
    this.drawing=on;
    if(!on)for(const resume of this.waiting.splice(0))resume();
  }

  finish(history:History,group:object,items:ErasedVector[]):void {
    if(!items.length){history.endGroup(group);return;}
    const task=this.calculate(history,group,items).finally(()=>this.jobs.delete(task));
    this.jobs.add(task);
  }

  private async calculate(history:History,group:object,items:ErasedVector[]):Promise<void> {
    const after=history.state;
    try {
      const result=await this.worker.run<VectorCut[]>('erase',items.map(v=>v.masked),AbortSignal.timeout(15000));
      const changes=new Map<number,(o:Obj)=>Obj|null>();
      items.forEach(({original,masked},i)=>{
        const cut=result[i];
        if(!cut||cut==='mask')return;
        changes.set(masked.id,o=>{
          // Перенос, поворот и смена цвета сохраняют локальные координаты.
          // Следующий проход ластика уже имеет собственный массив и свой расчёт.
          if(o.kind!=='vector'||o.erasures!==masked.erasures||o.d!==masked.d||o.clip!==masked.clip)return o;
          const next=cut==='miss'&&o===masked&&!original.erasures?.length?original:applyCut(o,cut);
          this.resolved.set(o,next);
          return next;
        });
      });
      // Не заменяем опорные объекты нового жеста под пером (в том числе X).
      while(this.drawing)await new Promise<void>(resolve=>this.waiting.push(resolve));
      history.refineGroup(group,after,changes);
    } catch(error) {
      history.endGroup(group);
      console.warn('Сохранена маска ластика',error);
    }
  }
}
