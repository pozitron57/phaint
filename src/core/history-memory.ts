// Оценка удерживаемых историей данных. Общие объекты, строки и буферы считаются один раз.
// Это бюджет данных JavaScript, а не показание всей памяти процесса/кэшей Chromium.
import type { StrokeObj } from './types.ts';

const recordBytes = (fields: number): number => 128 + fields * 16;

/** Размер и вложенные ссылки меняются только при первой или последней ссылке. */
function reference<T>(refs: Map<T, number>, value: T, delta: 1|-1): boolean {
  const count = refs.get(value) ?? 0, next = count + delta;
  if (next > 0) refs.set(value, next); else refs.delete(value);
  return count === 0 || next === 0;
}

export class HistoryMemory {
  bytes = 0;
  private refs = new Map<object, number>();
  // Одни и те же цвета, виды объектов и кистей повторяются во всём рисунке.
  private strings = new Map<string, number>();

  retain(value: unknown): void { this.change(value, 1); }
  release(value: unknown): void { this.change(value, -1); }
  clear(): void { this.refs.clear(); this.strings.clear(); this.bytes = 0; }

  private change(value: unknown, delta: 1|-1): void {
    if (typeof value === 'string') {
      if (reference(this.strings, value, delta)) this.bytes += delta * (48 + value.length * 2);
      return;
    }
    if (value === null || typeof value !== 'object' || !reference(this.refs, value, delta)) return;
    if (value instanceof ArrayBuffer) { this.bytes += delta * (64 + value.byteLength); return; }
    if (ArrayBuffer.isView(value)) {
      this.bytes += delta * 64; this.change(value.buffer, delta); return;
    }
    if ('kind' in value && value.kind === 'stroke' && this.ink(value as StrokeObj, delta)) return;
    const array = Array.isArray(value);
    const values = array ? value : Object.values(value);
    this.bytes += delta * (array ? 64 + values.length * 8 : recordBytes(values.length));
    for (const child of values) {
      if (typeof child === 'object' || typeof child === 'string') this.change(child, delta);
    }
  }

  /** При массовом переносе не собираем Object.values с координатами каждого штриха и рамки.
   * У makeStroke восемь полей. Любые добавочные данные кроме параметров пера
   * (группы, маски, фигуры и т. д.) обрабатывает обычный обход. */
  private ink(o: StrokeObj, delta: 1|-1): boolean {
    // Во вложенных данных тоже может встретиться kind='stroke'. Одного числа
    // полей недостаточно, если вместо одной из координат есть другая ссылка.
    const box = o.bbox;
    if (!box || !(o.pts instanceof Float32Array) || typeof o.color !== 'string' ||
        typeof o.id !== 'number' || typeof o.z !== 'number' || typeof o.ox !== 'number' || typeof o.oy !== 'number' ||
        typeof box.minX !== 'number' || typeof box.minY !== 'number' || typeof box.maxX !== 'number' || typeof box.maxY !== 'number' ||
        (o.nibAngle !== undefined && typeof o.nibAngle !== 'number') || (o.nibAspect !== undefined && typeof o.nibAspect !== 'number')) return false;
    const fields = 8 + Number('brush' in o) + Number('nibAngle' in o) + Number('nibAspect' in o);
    if (Object.keys(o).length !== fields || Object.keys(box).length !== 4) return false;
    this.bytes += delta * recordBytes(fields);
    if (reference(this.refs, box, delta)) this.bytes += delta * recordBytes(4);
    this.change(o.pts, delta);
    this.change(o.color, delta);
    this.change(o.kind, delta);
    if (o.brush !== undefined) this.change(o.brush, delta);
    return true;
  }
}
