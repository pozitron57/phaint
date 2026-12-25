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

interface Entry { edit: Edit | GroupEdit; before: number; after: number; group?: object; redoBefore?: Entry[] }

/** Внутри жеста обновляем только затронутые объекты. Иначе каждый новый
 * разрез ластика заново перебирает все фрагменты с начала прохода. */
class GroupEdit {
  private added = new Map<number, Obj>();
  private removed = new Map<number, Obj>();

  /** Приближённый размер двух временных таблиц без самих объектов. */
  get tableBytes(): number {
    return 2 * 128 + (this.added.size + this.removed.size) * 32;
  }

  append(edit: Edit, memory: HistoryMemory): void {
    // Сначала удерживаем новые версии: они могут делить данные со старыми.
    for (const o of edit.added) memory.retain(o);
    for (const o of edit.removed) {
      const intermediate = this.added.get(o.id);
      if (intermediate) {
        this.added.delete(o.id);
        memory.release(intermediate);
      } else {
        this.removed.set(o.id, o);
        memory.retain(o);
      }
    }
    for (const o of edit.added) this.added.set(o.id, o);
  }

  finish(memory: HistoryMemory): Edit {
    const edit = { added: [...this.added.values()], removed: [...this.removed.values()] };
    memory.retain(edit);
    for (const o of edit.added) memory.release(o);
    for (const o of edit.removed) memory.release(o);
    return edit;
  }
}

export class History {
  private doc: Doc;
  private undone: Entry[] = [];
  private done: Entry[] = [];
  private sequence = 0;
  private memory = new HistoryMemory();
  readonly maxBytes: number;
  onTrim?: (oversized: boolean) => void;
  get bytes(): number {
    const edit = this.done.at(-1)?.edit;
    return this.memory.bytes + (edit instanceof GroupEdit ? edit.tableBytes : 0);
  }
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
    let entry: Entry;
    if (group && last?.group === group) {
      entry = last;
      // Для одиночной правки, даже при сдвиге всего рисунка, таблицы не нужны.
      if (!(entry.edit instanceof GroupEdit)) {
        const changes = new GroupEdit();
        changes.append(entry.edit, this.memory);
        this.memory.release(entry.edit);
        entry.edit = changes;
      }
      entry.edit.append(edit, this.memory);
    } else {
      entry = { edit, before: this.state, after: this.state, group, redoBefore: group ? this.undone : undefined };
      this.done.push(entry); this.memory.retain(edit);
      if (group) this.undone = [];
      else {
        for (const old of this.undone) this.memory.release(old.edit);
        this.undone.length = 0;
      }
    }
    entry.after = ++this.sequence;
    this.state = entry.after;
    // Незавершённый жест и прежний Redo временно удерживаются для точного Esc.
    if (!group) this.trim();
    this.doc.apply(edit.added, edit.removed, priority);
  }

  private snapshot(entry: Entry): Edit {
    if (entry.edit instanceof GroupEdit) entry.edit = entry.edit.finish(this.memory);
    return entry.edit;
  }

  /** Один проход ластика — одна отмена, даже если он менял документ во многих кадрах. */
  endGroup(group: object): void {
    const entry = this.done.at(-1);
    if (entry?.group === group) {
      this.snapshot(entry);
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
      const {added,removed}=this.snapshot(last);
      const before=new Set(removed);
      // Проход по просвету буквы не должен ни менять документ, ни лишать Redo.
      // Два быстрых прохода могут также полностью стереть один и тот же объект.
      if(added.every(o=>{const next=replace(o);return !next||before.delete(next);})&&!before.size){
        this.cancelGroup(group);return;
      }
    }
    const update=(entry:Entry)=>{
      const old=this.snapshot(entry);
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
    const edit = this.snapshot(entry);
    this.memory.release(edit);
    this.undone = entry.redoBefore ?? [];
    this.doc.apply(edit.removed, edit.added);
  }

  undo(): boolean {
    const pending = this.done.at(-1)?.group;
    if (pending) this.endGroup(pending);
    const entry = this.done.pop();
    if (!entry) return false;
    const edit = this.snapshot(entry);
    this.state = entry.before;
    this.undone.push(entry);
    this.doc.apply(edit.removed, edit.added);
    return true;
  }

  redo(): boolean {
    const entry = this.undone.pop();
    if (!entry) return false;
    const edit = this.snapshot(entry);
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
