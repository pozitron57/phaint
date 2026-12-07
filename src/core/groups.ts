// Постоянная группа объединяет выбор объектов, сохраняя их геометрию и положение в стопке.
import { isLocked, type Obj } from './types.ts';

export function selectionUnit(object:Obj): string|number {
  return object.groups?.[0]??object.id;
}

export function includeGroupMembers(selected:Obj[],objects:Iterable<Obj>):Obj[] {
  const groups=new Set(selected.flatMap(o=>o.groups?.length?[o.groups[0]]:[]));
  if(!groups.size)return selected;
  const ids=new Set(selected.map(o=>o.id)),result=selected.slice();
  for(const o of objects){
    if(o.groups&&groups.has(o.groups[0])&&!ids.has(o.id)&&!isLocked(o))result.push(o);
  }
  return result;
}

/** Рамка и раздвижение захватывают группу только целиком. */
export function enclosedObjects(objects:Iterable<Obj>, inside:(o:Obj)=>boolean):Obj[] {
  const found:Obj[]=[],partial=new Set<string>();
  for(const o of objects){
    if(isLocked(o))continue;
    if(inside(o))found.push(o);
    else if(o.groups?.length)partial.add(o.groups[0]);
  }
  return partial.size?found.filter(o=>!o.groups||!partial.has(o.groups[0])):found;
}

export function withoutOuterGroup(o:Obj):Obj {
  const {groups,...rest}=o;
  return groups&&groups.length>1?{...rest,groups:groups.slice(1)}:rest;
}
