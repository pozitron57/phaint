// Порядок объектов: устойчивое перемещение выделения, подложки остаются под рисунком.
// Меняется только z; геометрия, маски и ресурсы объектов сохраняются по ссылке.
import { isLocked, type Obj } from './types.ts';
import type { Edit } from './history.ts';
import type { BBox } from './geom.ts';
import RBush from 'rbush';

export type ObjectOrder = 'front'|'back'|'forward'|'backward';

/** В порядке движения пропускаем удалённые штрихи до первого пересечения рамок. */
function stepForward(objects: Obj[], selected: ReadonlySet<number>): Obj[] {
  const next: Obj[] = [], pending: Obj[] = [];
  const bounds = new RBush<BBox>();
  const lastNeighbor = objects.findLastIndex(o => !selected.has(o.id));
  for (let i = 0; i <= lastNeighbor; i++) {
    const o = objects[i];
    if (selected.has(o.id)) {
      pending.push(o);
      bounds.insert(o.bbox);
    } else {
      next.push(o);
      if (pending.length && bounds.collides(o.bbox)) {
        for (const member of pending) next.push(member);
        pending.length = 0;
        bounds.clear();
      }
    }
  }
  // Если перекрытий впереди больше нет, доводим выделение до самого края.
  return next.concat(pending, objects.slice(lastNeighbor + 1));
}

export function reorderObjects(objects:Iterable<Obj>,selected:ReadonlySet<number>,direction:ObjectOrder):Edit {
  const all=[...objects],movable=all.filter(o=>!isLocked(o)).sort((a,b)=>a.z-b.z);
  const picked=(o:Obj)=>selected.has(o.id);
  let next:Obj[];
  if(direction==='front')next=[...movable.filter(o=>!picked(o)),...movable.filter(picked)];
  else if(direction==='back')next=[...movable.filter(picked),...movable.filter(o=>!picked(o))];
  else if(direction==='forward')next=stepForward(movable,selected);
  else next=stepForward(movable.toReversed(),selected).reverse();
  const added:Obj[]=[],changed=new Set<number>();
  if(next.every((o,i)=>o===movable[i]))return {added,removed:[]};
  const floor=all.reduce((z,o)=>isLocked(o)?Math.max(z,o.z):z,0);
  // Обычно достаточно обменять готовые номера. Фрагменты после ластика имеют одинаковый z:
  // тогда один раз даём рисунку строгий порядок, без дробных номеров и потери точности.
  const unique=movable.every((o,i)=>o.z>(i?movable[i-1].z:floor));
  for(let i=0;i<next.length;i++){
    const o=next[i],z=unique?movable[i].z:floor+i+1;
    if(!unique||o.z!==z){changed.add(o.id);added.push(o.z===z?o:{...o,z});}
  }
  // При нормализации включаем и неизменившиеся номера: Undo вставит все фрагменты
  // с одинаковым z в их прежнем порядке, а не в порядке нового выделения.
  return {added,removed:movable.filter(o=>changed.has(o.id))};
}
