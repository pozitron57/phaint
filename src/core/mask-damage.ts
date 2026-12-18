// Область изменений при добавлении/отмене маски. Геометрия и оформление должны остаться прежними.
// Это позволяет перерисовать маленький участок плитки, не трогая остальной большой SVG-контур.
import { markBounds } from './erasures.ts';
import { bboxUnion, type BBox } from './geom.ts';
import { objectMatrix } from './transform.ts';
import type { Obj } from './types.ts';

export function maskDamage(added:readonly Obj[],removed:readonly Obj[]):BBox|undefined {
  if(!added.length||added.length!==removed.length)return;
  if(added[0].id===removed[0].id&&added[0].erasures===removed[0].erasures)return;
  const previous=new Map(removed.map(o=>[o.id,o]));let bounds:BBox|undefined;
  for(const o of added){
    const old=previous.get(o.id);if(!old)return;
    const a=old as unknown as Record<string,unknown>,b=o as unknown as Record<string,unknown>;
    for(const key of new Set([...Object.keys(a),...Object.keys(b)]))if(key!=='erasures'&&a[key]!==b[key])return;
    const before=old.erasures??[],after=o.erasures??[];
    const short=before.length<after.length?before:after,long=short===before?after:before;
    if(short.length===long.length)return;
    const prefix='blocks' in short?short.blocks:[],blocks='blocks' in long?long.blocks:[];
    const head='blocks' in short?short.tail:short,tail='blocks' in long?long.tail:long;
    // При обычном движении общие все завершённые блоки. Сравниваем только хвост.
    if(prefix!==blocks&&prefix.some((block,i)=>block!==blocks[i]))return;
    const next=blocks[prefix.length]?.marks??tail;
    if(head!==next&&head.some((mark,i)=>mark!==next[i]))return;
    const matrix=objectMatrix(o);
    for(let i=prefix.length;i<=blocks.length;i++){
      const marks=blocks[i]?.marks??tail;
      for(let j=i===prefix.length?head.length:0;j<marks.length;j++){
        const box=markBounds(marks[j],matrix);
        bounds=bounds?bboxUnion(bounds,box):box;
      }
    }
  }
  return bounds;
}
