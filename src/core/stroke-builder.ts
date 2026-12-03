// Отсчёты пера → ось штриха. Касание, движение и обороты используют одну кисть.
// Предпросмотр и готовый объект получают один профиль нажима и сужения.
import { type PenSettings, widthFactor } from './brush.ts';
import { PointFilter } from './filter.ts';
import { FountainNib, type NibMotion } from './fountain-nib.ts';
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

function taper(points: number[], startLength: number, endLength: number): void {
  let total = 0;
  for (let i = 3; i < points.length; i += 3) {
    total += Math.hypot(points[i] - points[i - 3], points[i + 1] - points[i - 2]);
  }
  let dist = 0;
  for (let i = 0; i < points.length; i += 3) {
    if (i) dist += Math.hypot(points[i] - points[i - 3], points[i + 1] - points[i - 2]);
    const progress = Math.min(dist / startLength, (total - dist) / endLength);
    if (progress < 1) points[i + 2] *= TIP_SCALE + (1 - TIP_SCALE) * Math.sqrt(progress);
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
  private nib?: FountainNib;
  private motion?: NibMotion;
  get nibAngle(): number | undefined { return this.nib?.angle; }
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
    if (pen.fountain) {
      // Наклон площадки и направление широкого хода фиксируются в координатах планшета.
      this.nib = new FountainNib(o, toWorld(sx - .22, sy + 1), toWorld(sx + 1, sy - .20), pen.width, scale);
    }
    this.filter.configure(pen.smoothing);
  }

  private setTip(sx: number, sy: number): void {
    const p = this.toWorld(sx, sy);
    this.tipX = p.x - this.ox;
    this.tipY = p.y - this.oy;
  }

  private appendContact(points: number[], x: number, y: number, previousWidth: number, motion?: NibMotion): NibMotion | undefined {
    if (this.nib) return this.nib.append(points, x, y, this.tipWidth, previousWidth, motion);
    append(points, x, y, this.tipWidth);
    return undefined;
  }

  /** Реальный отсчёт в контакте. Фильтр ведёт ось, видимый конец доходит до пера. */
  add(sx: number, sy: number, pressure: number, t: number): void {
    this.setTip(sx, sy);
    const f = this.filter.filter(sx, sy, t);
    this.pressure = this.points.length ? (this.pressure + pressure) / 2 : pressure;
    const previousWidth = this.tipWidth;
    this.tipWidth = this.pen.width * widthFactor(this.pen, this.pressure, this.filter.speed);
    const p = this.toWorld(f.x, f.y);
    this.motion = this.appendContact(this.points, p.x - this.ox, p.y - this.oy, previousWidth, this.motion);
  }

  /** Pointerup сообщает только положение. Продлеваем уже показанный след с его последним нажимом. */
  releaseAt(sx: number, sy: number): void {
    if (!this.points.length) return;
    this.motion = this.appendContact(this.points, this.tipX, this.tipY, this.tipWidth, this.motion);
    this.setTip(sx, sy);
  }

  previewPoints(extra?: ArrayLike<number>): Float32Array {
    const points = this.points.slice();
    let motion = this.motion;
    if (points.length) motion = this.appendContact(points, this.tipX, this.tipY, this.tipWidth, motion);
    if (this.nib && points.length && extra?.length) {
      const forecast = points.slice(-3);
      let previousWidth = this.tipWidth;
      for (let i = 0; i < extra.length; i += 3) {
        motion = this.nib.append(forecast, extra[i], extra[i + 1], extra[i + 2], previousWidth, motion);
        previousWidth = extra[i + 2];
      }
      extra = forecast.slice(3);
    }
    if (this.pen.taper > 0) {
      const length = this.pen.taper * TAPER_LEN * this.pen.width;
      // У пера сужение при отрыве укладывается в одну ширину наконечника.
      // Длинный входной росчерк не заставляет чернила расти вдали от руки.
      taper(points, length, this.nib ? Math.min(length, this.pen.width) : length);
    }
    // Отпечатки пера закреплены за отсчётами. Новые движения только продлевают след.
    const contact = simplify(points, this.nib ? 0 : SIMPLIFY_TOL / this.scale);
    if (!extra?.length || !contact.length) return contact;
    // Прогноз ведёт собственную кромку. Принятая часть остаётся точно такой,
    // какой её сохранит отрыв без дополнительных движений.
    const forecast: Float32Array = Float32Array.from(extra);
    if (this.pen.taper > 0) {
      for (let i = 2; i < forecast.length; i += 3) forecast[i] *= TIP_SCALE;
    }
    const preview = new Float32Array(contact.length + forecast.length);
    preview.set(contact);
    preview.set(forecast, contact.length);
    return preview;
  }

  finish(): Float32Array | null {
    return this.points.length ? this.previewPoints() : null;
  }
}
