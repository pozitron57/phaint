// Область изменений при добавлении/отмене маски. Геометрия и оформление должны остаться прежними.
// Это позволяет перерисовать маленький участок плитки, не трогая остальной большой SVG-контур.
import { addedMarkBounds } from './erasures.ts';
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
    const box=addedMarkBounds(short,long,objectMatrix(o));
    if(!box)return;
    bounds=bounds?bboxUnion(bounds,box):box;
  }
  return bounds;
}
