// Отсчёты пера → ось штриха. Касание, движение и обороты используют одну кисть.
// Предпросмотр и готовый объект получают один профиль нажима и сужения.
import { type WritingSettings, broadFactor, fountainWidth, penRange, penWidth, smoothPenPressure } from './brush.ts';
import { PointFilter } from './filter.ts';
import { FountainNib } from './fountain-nib.ts';
import type { Pt } from './geom.ts';
import type { StrokeObj } from './types.ts';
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

function taper(points: number[], length: number, minWidth: number): void {
  let total = 0;
  for (let i = 3; i < points.length; i += 3) {
    total += Math.hypot(points[i] - points[i - 3], points[i + 1] - points[i - 2]);
  }
  let dist = 0;
  for (let i = 0; i < points.length; i += 3) {
    if (i) dist += Math.hypot(points[i] - points[i - 3], points[i + 1] - points[i - 2]);
    const progress = Math.min(dist, total - dist) / length;
    if (progress < 1) points[i + 2] = minWidth + (points[i + 2] - minWidth) * (TIP_SCALE + (1 - TIP_SCALE) * Math.sqrt(progress));
  }
}

export class StrokeBuilder {
  readonly ox: number;
  readonly oy: number;
  private points: number[] = [];
  private readonly widthAt: (pressure: number, speed: number) => number;
  private readonly taperLength: number;
  private readonly minWidth: number;
  private toWorld: (sx: number, sy: number) => Pt;
  private scale: number;
  private filter = new PointFilter();
  private readonly nib?: FountainNib;
  readonly brush: Pick<StrokeObj, 'brush' | 'nibAngle' | 'nibAspect'>;
  private pressure = 0;
  private tipX = 0;
  private tipY = 0;
  private lift?: Pt;
  tipWidth = 0;

  constructor(brush: WritingSettings, toWorld: (sx: number, sy: number) => Pt, scale: number, sx: number, sy: number) {
    this.toWorld = toWorld;
    this.scale = scale;
    const o = toWorld(sx, sy);
    this.ox = o.x;
    this.oy = o.y;
    const range = penRange(brush);
    if ('contrast' in brush) {
      this.nib = new FountainNib(brush, toWorld, scale, sx, sy);
      const factor = broadFactor(brush);
      this.widthAt = pressure => fountainWidth(range, brush.curve, pressure) / factor;
      this.brush = {brush:'round', nibAngle:this.nib.angle, nibAspect:this.nib.aspect};
      this.taperLength = 0;
      this.minWidth = 0;
    } else {
      this.brush = {brush:'round'};
      this.filter.configure(brush.smoothing);
      this.minWidth = range.min;
      this.widthAt = (pressure, speed) => penWidth(range, brush.curve, pressure, brush.speed, speed);
      this.taperLength = brush.taper * TAPER_LEN * brush.width;
    }
  }

  private setTip(sx: number, sy: number): void {
    const p = this.toWorld(sx, sy);
    this.tipX = p.x - this.ox;
    this.tipY = p.y - this.oy;
  }

  /** У ручки фильтруем экранные координаты, у пера траекторию и раскрытие ведёт FountainNib. */
  add(sx: number, sy: number, pressure: number, t: number): void {
    this.setTip(sx, sy);
    const previous = this.points.length ? this.pressure : pressure;
    this.pressure = this.nib ? (previous + pressure) / 2 : smoothPenPressure(previous, pressure);
    if (this.nib) {
      const previousWidth = this.tipWidth;
      this.tipWidth = this.widthAt(this.pressure, 0);
      this.nib.add(this.points, this.tipX, this.tipY, this.tipWidth, previousWidth);
    } else {
      const f = this.filter.filter(sx, sy, t), p = this.toWorld(f.x, f.y);
      this.tipWidth = this.widthAt(this.pressure, this.filter.speed);
      append(this.points, p.x - this.ox, p.y - this.oy, this.tipWidth);
    }
  }

  /** Pointerup сообщает только положение. Продлеваем уже показанный след с его последним нажимом. */
  releaseAt(sx: number, sy: number): void {
    if (!this.points.length) return;
    if (!this.nib) {
      this.lift = this.toWorld(sx, sy);
      return;
    }
    this.setTip(sx, sy);
    this.nib.add(this.points, this.tipX, this.tipY, this.tipWidth, this.tipWidth);
  }

  previewPoints(extra?: ArrayLike<number>): Float32Array {
    if (this.nib) return simplify(this.points, 0);
    // Последняя точка фильтра лежит на отрезке от предыдущей к кончику.
    // При спаде нажима ведём сужение до самого контакта. Дублирование новой
    // толщины в отстающей точке оставляло короткую ступеньку. Саму ось храним
    // целиком на случай, если движение продолжится.
    const n = this.points.length;
    const falling = n >= 6 && this.tipWidth < this.points[n - 4];
    const points = this.points.slice(0, falling ? n - 3 : n);
    if (n) append(points, this.tipX, this.tipY, this.tipWidth);
    if (this.lift) append(points, this.lift.x - this.ox, this.lift.y - this.oy, this.tipWidth);
    if (this.taperLength > 0) taper(points, this.taperLength, this.minWidth);
    const contact = simplify(points, SIMPLIFY_TOL / this.scale);
    if (!extra?.length || !contact.length) return contact;
    const forecast = Float32Array.from(extra);
    if (this.taperLength > 0) {
      for (let i = 2; i < forecast.length; i += 3) forecast[i] = this.minWidth + (forecast[i] - this.minWidth) * TIP_SCALE;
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
