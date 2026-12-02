// Отсчёты пера → ось штриха. Касание, движение и обороты используют одну кисть.
// Предпросмотр и готовый объект получают один профиль нажима и сужения.
import { type PenSettings, widthFactor } from './brush.ts';
import { PointFilter } from './filter.ts';
import type { Pt } from './geom.ts';
import { simplify } from './simplify.ts';

/** Допуск упрощения оси, экранные px. */
const SIMPLIFY_TOL = 0.1;
/** Длина сужения конца при taper = 1, в толщинах линии. */
const TAPER_LEN = 10;
const TIP_SCALE = 0.25;

function append(points: number[], x: number, y: number, w: number): void {
  const i = points.length - 3;
  if (x !== points[i] || y !== points[i + 1] || w !== points[i + 2]) points.push(x, y, w);
}

function taper(points: number[], length: number): void {
  let total = 0;
  for (let i = 3; i < points.length; i += 3) {
    total += Math.hypot(points[i] - points[i - 3], points[i + 1] - points[i - 2]);
  }
  let dist = 0;
  for (let i = 0; i < points.length; i += 3) {
    if (i) dist += Math.hypot(points[i] - points[i - 3], points[i + 1] - points[i - 2]);
    const near = Math.min(dist, total - dist);
    if (near < length) points[i + 2] *= TIP_SCALE + (1 - TIP_SCALE) * Math.sqrt(near / length);
  }
}

export class StrokeBuilder {
  readonly ox: number;
  readonly oy: number;
  private points: number[] = [];
  private pen: PenSettings;
  private toWorld: (sx: number, sy: number) => Pt;
  private scale: number;
  private filter = new PointFilter();
  private pressure = 0;
  private tipX = 0;
  private tipY = 0;
  tipWidth = 0;

  constructor(pen: PenSettings, toWorld: (sx: number, sy: number) => Pt, scale: number, sx: number, sy: number) {
    this.pen = pen;
    this.toWorld = toWorld;
    this.scale = scale;
    const o = toWorld(sx, sy);
    this.ox = o.x;
    this.oy = o.y;
    this.filter.configure(pen.smoothing);
  }

  private setTip(sx: number, sy: number): void {
    const p = this.toWorld(sx, sy);
    this.tipX = p.x - this.ox;
    this.tipY = p.y - this.oy;
  }

  /** Реальный отсчёт в контакте. Фильтр ведёт ось, видимый конец доходит до пера. */
  add(sx: number, sy: number, pressure: number, t: number): void {
    this.setTip(sx, sy);
    const f = this.filter.filter(sx, sy, t);
    this.pressure = this.points.length ? (this.pressure + pressure) / 2 : pressure;
    this.tipWidth = this.pen.width * widthFactor(this.pen, this.pressure, this.filter.speed);
    const p = this.toWorld(f.x, f.y);
    append(this.points, p.x - this.ox, p.y - this.oy, this.tipWidth);
  }

  /** Pointerup сообщает только положение. Продлеваем уже показанный след с его последним нажимом. */
  releaseAt(sx: number, sy: number): void {
    if (!this.points.length) return;
    append(this.points, this.tipX, this.tipY, this.tipWidth);
    this.setTip(sx, sy);
  }

  previewPoints(extra?: ArrayLike<number>): Float32Array {
    const points = this.points.slice();
    if (points.length) append(points, this.tipX, this.tipY, this.tipWidth);
    if (this.pen.taper > 0) taper(points, this.pen.taper * TAPER_LEN * this.pen.width);
    const contact = simplify(points, SIMPLIFY_TOL / this.scale);
    if (!extra?.length || !contact.length) return contact;
    // Прогноз продолжает готовый кончик. Его исчезновение при отрыве сохраняет
    // всю принятую часть, включая уже показанное сужение.
    const preview = new Float32Array(contact.length + extra.length);
    preview.set(contact);
    preview.set(extra, contact.length);
    if (this.pen.taper > 0) {
      for (let i = contact.length + 2; i < preview.length; i += 3) preview[i] *= TIP_SCALE;
    }
    return preview;
  }

  finish(): Float32Array | null {
    return this.points.length ? this.previewPoints() : null;
  }
}
