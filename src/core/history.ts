// Отмена и повтор. Правка — пара списков «добавлено / удалено»; отмена применяет её наоборот.
import type { Doc } from './doc.ts';
import type { BBox } from './geom.ts';
import type { Obj } from './types.ts';
import { HistoryMemory } from './history-memory.ts';

export const HISTORY_BYTES = 128 * 1024 * 1024;

export interface Edit {
  readonly added: readonly Obj[];
  readonly removed: readonly Obj[];
}

interface Entry { edit: Edit; before: number; after: number; group?: object; redoBefore?: Entry[] }

/** Последовательные правки: промежуточные фрагменты не попадают в итоговую отмену. */
function combine(first: Edit, next: Edit): Edit {
  const added = new Map(first.added.map(o => [o.id, o]));
  const removed = new Map(first.removed.map(o => [o.id, o]));
  for (const o of next.removed) if (!added.delete(o.id)) removed.set(o.id, o);
  for (const o of next.added) added.set(o.id, o);
  return { added: [...added.values()], removed: [...removed.values()] };
}

export class History {
  private doc: Doc;
  private undone: Entry[] = [];
  private done: Entry[] = [];
  private sequence = 0;
  private memory = new HistoryMemory();
  readonly maxBytes: number;
  onTrim?: (oversized: boolean) => void;
  get bytes(): number { return this.memory.bytes; }
  /** Идентификатор состояния: отмена к сохранённому состоянию снимает признак изменений. */
  state = 0;

  constructor(doc: Doc, maxBytes = HISTORY_BYTES) {
    this.doc = doc;
    this.maxBytes = Math.max(0, maxBytes);
  }

  get canUndo(): boolean {
    return this.done.length > 0;
  }

  get canRedo(): boolean {
    return this.undone.length > 0;
  }

  /** Применить правку к документу и запомнить её. */
  commit(edit: Edit, group?: object, priority?: BBox): void {
    if (!edit.added.length && !edit.removed.length) return;
    const previous = this.done.at(-1);
    if (previous?.group && previous.group !== group) this.endGroup(previous.group);
    const last = this.done.at(-1);
    const entry: Entry = group && last?.group === group ? last
      : { edit, before: this.state, after: this.state, group, redoBefore: group ? [...this.undone] : undefined };
    if (entry === last) {
      const next = combine(entry.edit, edit);
      this.memory.retain(next); this.memory.release(entry.edit); entry.edit = next;
    } else {
      this.done.push(entry); this.memory.retain(edit);
      if (!group) for (const old of this.undone) this.memory.release(old.edit);
    }
    entry.after = ++this.sequence;
    this.state = entry.after;
    this.undone.length = 0;
    // Незавершённый жест и прежний Redo временно удерживаются для точного Esc.
    if (!group) this.trim();
    this.doc.apply(edit.added, edit.removed, priority);
  }

  /** Один проход ластика — одна отмена, даже если он менял документ во многих кадрах. */
  endGroup(group: object): void {
    const entry = this.done.at(-1);
    if (entry?.group === group) {
      for (const old of entry.redoBefore ?? []) this.memory.release(old.edit);
      delete entry.group; delete entry.redoBefore; this.trim();
    }
  }

  /** Заменить временное представление результата жеста, не добавляя шаг Undo.
   * Пока Worker считал, результат мог попасть в последующие правки или в Redo.
   * Для одного исходного объекта нужна одна и та же замена во всей цепочке. */
  refineGroup(group:object,after:number,changes:ReadonlyMap<number,(o:Obj)=>Obj|null>):void {
    const cache=new Map<Obj,Obj|null>();
    const replace=(o:Obj):Obj|null=>{
      const change=changes.get(o.id);
      if(!change)return o;
      if(!cache.has(o))cache.set(o,change(o));
      return cache.get(o)??null;
    };
    const last=this.done.at(-1);
    if(last?.group===group){
      const {added,removed}=last.edit;
      const before=new Set(removed);
      // Проход по просвету буквы не должен ни менять документ, ни лишать Redo.
      // Два быстрых прохода могут также полностью стереть один и тот же объект.
      if(added.every(o=>{const next=replace(o);return !next||before.delete(next);})&&!before.size){
        this.cancelGroup(group);return;
      }
    }
    const update=(entry:Entry)=>{
      const old=entry.edit;
      if(!old.added.some(o=>replace(o)!==o)&&!old.removed.some(o=>replace(o)!==o))return;
      const remap=(objects:readonly Obj[])=>objects.map(replace).filter(o=>o!==null);
      const edit={added:remap(old.added),removed:remap(old.removed)};
      this.memory.retain(edit);this.memory.release(old);entry.edit=edit;
    };
    // Номера состояний растут даже после отмены и начала новой ветви.
    for(let i=this.done.length-1;i>=0&&this.done[i].after>=after;i--)update(this.done[i]);
    for(const entries of [this.undone,last?.redoBefore??[]]){
      for(const entry of entries){if(entry.after<after)break;update(entry);}
    }
    const added:Obj[]=[],removed:Obj[]=[];
    for(const id of changes.keys()){
      const o=this.doc.get(id);if(!o)continue;
      const next=replace(o);if(next===o)continue;
      removed.push(o);if(next)added.push(next);
    }
    this.endGroup(group);
    if(!last?.group)this.trim();
    if(removed.length)this.doc.apply(added,removed);
  }

  cancelGroup(group: object): void {
    const entry = this.done.at(-1);
    if (entry?.group !== group) return;
    this.done.pop(); this.state = entry.before;
    this.memory.release(entry.edit);
    this.undone = entry.redoBefore ?? [];
    this.doc.apply(entry.edit.removed, entry.edit.added);
  }

  undo(): boolean {
    const pending = this.done.at(-1)?.group;
    if (pending) this.endGroup(pending);
    const entry = this.done.pop();
    if (!entry) return false;
    const { edit } = entry;
    this.state = entry.before;
    this.undone.push(entry);
    this.doc.apply(edit.removed, edit.added);
    return true;
  }

  redo(): boolean {
    const entry = this.undone.pop();
    if (!entry) return false;
    const { edit } = entry;
    this.state = entry.after;
    this.done.push(entry);
    this.doc.apply(edit.added, edit.removed);
    return true;
  }

  clear(): void {
    this.done.length = this.undone.length = 0;
    this.memory.clear();
    this.state = ++this.sequence;
  }

  private trim(): void {
    let count = 0;
    while (count < this.done.length && this.bytes > this.maxBytes) {
      this.memory.release(this.done[count++].edit);
    }
    if (count) { this.done.splice(0, count); this.onTrim?.(!this.done.length); }
  }
}
