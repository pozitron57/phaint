// Параллельная отрисовка независимых плиток с чернилами. Планировщик плиток
// сам принимает готовую картинку в очередном кадре и дорисовывает свежие штрихи.
import type { Mat } from '../core/geom.ts';
import type { Obj, StrokeObj } from '../core/types.ts';

export interface TilePacket {
  size: number;
  matrix: Mat;
  first: boolean;
  last: boolean;
  strokes: StrokeObj[] | { origins: Float64Array; points: Float32Array; colors: string[] };
}

interface Task {
  count: number;
  sent: number;
  slot: Slot;
  bitmap?: ImageBitmap;
  cancelled?: boolean;
}
interface Slot {
  worker: Worker;
  // Ответы одного потока приходят в порядке отправки.
  pending: Task[];
  load: number;
}

const PACKET = 256;
const TIMEOUT = 5000;
const MAX_STROKE_BYTES = 1024 * 3 * Float32Array.BYTES_PER_ELEMENT;

/** У обычной ручки нужны лишь начальная точка, цвет и тройки координат.
 * Два временных буфера вместо копирования сотен объектов и отдельных осей. */
function pack(strokes:StrokeObj[]):TilePacket['strokes'] {
  let length=0;
  for(const o of strokes){
    if(o.brush!=='round'||o.nibAngle!==undefined||o.shape||o.dash||o.clip||o.matrix||o.opacity!==undefined){
      return strokes;
    }
    length+=o.pts.length;
  }
  const origins=new Float64Array(strokes.length*3),points=new Float32Array(length),colors:string[]=[];
  let offset=0;
  for(let i=0;i<strokes.length;i++){
    const o=strokes[i];
    points.set(o.pts,offset);offset+=o.pts.length;
    origins[i*3]=o.ox;origins[i*3+1]=o.oy;origins[i*3+2]=offset;
    colors.push(o.color);
  }
  return {origins,points,colors};
}

export class TileWorkers {
  private slots: Slot[] = [];
  private tasks = new Map<Obj[], Task>();
  private disabled = false;
  private timer = 0;

  private get limit(): number {
    if (this.disabled || typeof Worker==='undefined' || typeof OffscreenCanvas==='undefined') return 0;
    return Math.min(5, Math.max(1, (navigator.hardwareConcurrency || 4) - 2));
  }

  /** Загрузка скрипта перекрывается со временем между выделением и первым сдвигом. */
  prepare(): void {
    const limit = this.limit;
    if (!limit || this.slots.length>=limit) return;
    try {
      while (this.slots.length < limit) this.create();
      this.armTimer();
    } catch { this.fail(); }
  }

  private slot(): Slot | undefined {
    let best: Slot | undefined;
    for (const slot of this.slots) {
      const last = slot.pending.at(-1);
      // Занятый поток заканчивает одну плитку до начала следующей. При
      // быстрых сдвигах не копим за ним неограниченную очередь растров.
      if ((last && last.sent < last.count) || slot.pending.length>=12 || slot.load>=20000) continue;
      if (!best || slot.load < best.load) best = slot;
    }
    if (best?.load === 0 || this.slots.length >= this.limit) return best;
    return this.create();
  }

  private create(): Slot {
    const worker = new Worker('./tile-worker.js');
    const slot: Slot = { worker, pending: [], load: 0 };
    worker.onmessage = ({data}: MessageEvent<ImageBitmap>) => {
      const task = slot.pending.shift();
      if (!task) { data.close(); return; }
      slot.load -= task.count;
      if (task.cancelled) data.close();
      else task.bitmap = data;
    };
    worker.onerror = event => { event.preventDefault(); this.fail(); };
    worker.onmessageerror = () => this.fail();
    this.slots.push(slot);
    return slot;
  }

  /** -1 — результат ещё готовится, 0 — обычная отрисовка, иначе число готовых объектов. */
  render(q: Obj[], ctx: CanvasRenderingContext2D, matrix: Mat, deadline: number, start: boolean): number {
    let task = this.tasks.get(q);
    if (!task) {
      if (!start || !this.limit) return 0;
      // У локальной обрезки в OffscreenCanvas отличается сглаживание на границе.
      // Картинки, маски, обрезку и очень длинные штрихи оставляем в окне.
      if (!q.every(o => o.kind==='stroke' && !o.marker && !o.erasures && !o.clip && o.pts.buffer.byteLength<=MAX_STROKE_BYTES)) return 0;
      let slot: Slot | undefined;
      try { slot = this.slot(); } catch { this.fail(); return 0; }
      if (!slot) return 0;
      task = { count: q.length, sent: 0, slot };
      this.tasks.set(q, task);
      slot.pending.push(task);
      slot.load += task.count;
    }
    if (task.bitmap) {
      ctx.setTransform(1,0,0,1,0,0);
      ctx.drawImage(task.bitmap,0,0);
      task.bitmap.close();
      this.tasks.delete(q);
      return task.count;
    }
    if (task.sent === task.count) return -1;
    // Копируем только небольшие порции в пределах общего бюджета кадра.
    // Оригиналы точек всё время остаются доступны перу и истории.
    try {
      do {
        const end = Math.min(task.count, task.sent + PACKET);
        const strokes=pack(q.slice(task.sent,end) as StrokeObj[]);
        const packet:TilePacket={size:ctx.canvas.width, matrix, first:task.sent===0,
          last:end===task.count, strokes};
        task.slot.worker.postMessage(packet,Array.isArray(strokes)?[]:[strokes.origins.buffer,strokes.points.buffer]);
        task.sent = end;
      } while (task.sent < task.count && performance.now() < deadline);
    } catch { this.fail(); return 0; }
    this.armTimer();
    return -1;
  }

  private armTimer():void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      // При длительном предпросмотре готовые ответы могут ещё ждать своего кадра.
      if(this.slots.some(s=>s.pending.some(t=>!t.cancelled && t.sent===t.count)))this.fail();
      else this.dispose();
    }, TIMEOUT);
  }

  /** Заменённая очередь больше не может принять старые пиксели. */
  prune(active: Set<Obj[]>): void {
    for (const [queue, task] of this.tasks) {
      if (active.has(queue)) continue;
      task.cancelled = true;
      task.bitmap?.close();
      if (task.sent < task.count) {
        task.slot.pending.pop();
        task.slot.load -= task.count;
      }
      this.tasks.delete(queue);
    }
  }

  get pending(): boolean { return this.tasks.size > 0; }

  private fail(): void {
    this.disabled = true;
    this.dispose();
  }

  dispose(): void {
    for (const { worker, pending } of this.slots) {
      worker.onerror = worker.onmessageerror = null;
      worker.terminate();
      pending.length = 0;
    }
    for (const task of this.tasks.values()) task.bitmap?.close();
    this.slots.length = 0;
    this.tasks.clear();
    if (this.timer) window.clearTimeout(this.timer);
  }
}
