// Пространственный индекс объектов (R-дерево): быстрый ответ на вопрос
// «что лежит в этом прямоугольнике» без перебора всего документа.
import RBush from 'rbush';
import type { BBox } from './geom.ts';
import type { Obj } from './types.ts';

interface Item extends BBox {
  obj: Obj;
}

// Формат узла RBush.toJSON(). При общем сдвиге соседи остаются соседями.
type Branch = BBox & ({ leaf: true; children: Item[] } | { leaf: false; children: Branch[] });

/** Сумма полупериметров рамок. У разъехавшихся соседей рамки растут,
 * и запросы всё чаще попадают в ветви, где нет подходящих объектов. */
function span(node: Branch): number {
  let total = (node.maxX - node.minX) + (node.maxY - node.minY);
  if (!node.leaf) for (const child of node.children) total += span(child);
  return total;
}

function refitBranch(node: Branch): number {
  let total = 0;
  if (!node.leaf) for (const child of node.children) total += refitBranch(child);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const b of node.children) {
    minX = Math.min(minX, b.minX); minY = Math.min(minY, b.minY);
    maxX = Math.max(maxX, b.maxX); maxY = Math.max(maxY, b.maxY);
  }
  node.minX = minX; node.minY = minY; node.maxX = maxX; node.maxY = maxY;
  return total + (maxX - minX) + (maxY - minY);
}

export class SpatialIndex {
  private tree = new RBush<Item>(12);
  private items = new Map<number, Item>();
  private spanLimit?: number;

  insert(obj: Obj): void {
    this.spanLimit = undefined;
    const item: Item = { ...obj.bbox, obj };
    this.items.set(obj.id, item);
    this.tree.insert(item);
  }

  /** Быстрая вставка большой пачки. */
  load(objs: readonly Obj[]): void {
    this.spanLimit = undefined;
    const batch: Item[] = [];
    for (const obj of objs) {
      const item: Item = { ...obj.bbox, obj };
      this.items.set(obj.id, item);
      batch.push(item);
    }
    this.tree.load(batch);
  }

  /** Перенос большого выделения без повторной сортировки.
   * Границы считаем от объектов заново, чтобы при Undo не копились ошибки округления. */
  refit(objs: readonly Obj[]): void {
    for (const obj of objs) {
      const item = this.items.get(obj.id)!, b = obj.bbox;
      item.obj = obj;
      item.minX = b.minX; item.minY = b.minY; item.maxX = b.maxX; item.maxY = b.maxY;
    }
    const root: Branch = this.tree.toJSON();
    const partial = objs.length !== this.items.size;
    // Сравниваем с деревом до первого сдвига, иначе сотни мелких шагов
    // могут незаметно растянуть его. Перенос всего холста сохраняет разбиение.
    const limit = partial ? this.spanLimit ??= span(root) * 1.25 : Infinity;
    if (refitBranch(root) > limit) {
      this.tree.clear().load([...this.items.values()]);
      this.spanLimit = undefined;
    } else this.tree.fromJSON(root);
  }

  remove(obj: Obj): void {
    const item = this.items.get(obj.id);
    if (!item) return;
    this.spanLimit = undefined;
    this.items.delete(obj.id);
    this.tree.remove(item);
  }

  /** Только оформление изменилось: прямоугольник в дереве остался прежним. */
  replaceObject(obj:Obj):void {
    this.items.get(obj.id)!.obj=obj;
  }

  search(b: BBox): Obj[] {
    const found = this.tree.search(b);
    const out: Obj[] = new Array(found.length);
    for (let i = 0; i < found.length; i++) out[i] = found[i].obj;
    return out;
  }

  clear(): void {
    this.spanLimit = undefined;
    this.tree.clear();
    this.items.clear();
  }
}
