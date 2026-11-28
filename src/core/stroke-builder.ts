// Сборка штриха из отсчётов пера: сглаживание траектории, прореживание точек,
// толщина по нажатию. Тап даёт полную точку, маленький оборот закрашивает её по следу пера.
// Не знает про DOM и холст — только числа.
import { type PenSettings, widthFactor } from './brush.ts';
import { PointFilter } from './filter.ts';
import type { Pt } from './geom.ts';
import { type Loops, strokeOutline } from './outline.ts';
import { simplify } from './simplify.ts';

/** Минимальное расстояние между принятыми точками, экранные px. */
const MIN_STEP = 0.6;
/** Допуск упрощения готового штриха, экранные px. */
const SIMPLIFY_TOL = 0.1;
/** Длина сужения конца при taper = 1, в толщинах линии. */
const TAPER_LEN = 10;
/** Допуск дрожи при касании: не больше 4 экранных px, для тонкой кисти меньше. */
const MAX_TAP_DRIFT = 4;
/** Начатая у края дуга может пройти диаметр зоны касания, прежде чем вернётся к началу. */
const LOOP_REACH = 2;
/** Окно вмещает полный оборот при самом частом вводе с шагом MIN_STEP. */
const TAP_WINDOW = Math.ceil(2 * Math.PI * LOOP_REACH * MAX_TAP_DRIFT / MIN_STEP) + 1;

/** У почти замкнутого оборота последний просвет мал, а отдельный шаг занимает
 * не больше примерно четверти периметра. Для круга 2·площадь/периметр — его радиус.
 * Встречные проходы дрожи вычитаются, у узкого зигзага круглость 4πS/P² ниже ⅔.
 * Проверяем хвост пути, чтобы можно было начать кружить и после долгого удержания. */
function loopStart(points: number[], scale: number): number {
  const end = points.length - 3;
  if (end < 12) return -1;
  let prevX = 0, prevY = 0, length = 0, longestStep = 0, twiceArea = 0;
  for (let i = end - 3; i >= 0; i -= 3) {
    const x = (points[i] - points[end]) * scale, y = (points[i + 1] - points[end + 1]) * scale;
    const step = Math.hypot(x - prevX, y - prevY);
    length += step;
    longestStep = Math.max(longestStep, step);
    twiceArea += x * prevY - y * prevX;
    prevX = x; prevY = y;
    if (end - i < 12) continue;
    const chord = Math.hypot(x, y);
    const perimeter = length + chord, area2 = Math.abs(twiceArea);
    if (chord * 8 > perimeter || longestStep > .26 * perimeter) continue;
    if (area2 >= MIN_STEP * perimeter && 3 * Math.PI * area2 >= perimeter * perimeter) return i;
  }
  return -1;
}

function taperScale(u: number): number {
  return u >= 1 ? 1 : 0.25 + 0.75 * Math.sqrt(Math.max(0, u));
}

export class StrokeBuilder {
  /** Начало локальных координат штриха в мире. */
  readonly ox: number;
  readonly oy: number;
  /** Принятые точки: тройки x, y, w в локальных координатах. */
  readonly data: number[] = [];

  private pen: PenSettings;
  private toWorld: (sx: number, sy: number) => Pt;
  private scale: number;
  private filter = new PointFilter();
  private started = false;
  private pressure = 0;
  private lastSX = 0;
  private lastSY = 0;
  private length = 0;
  private taperLen: number;
  private tipX = 0;
  private tipY = 0;
  private tipW = 0;
  /** Сырые локальные x,y,w. После распознавания кружка продолжает непосредственно data. */
  private tapPoints: number[] | null = [];
  /** Конец закрашенного кружка в data. При продолжении линии её сужение начинается за ним. */
  private dotEnd = 0;
  private tapRadius2: number;
  private maxDrift2 = 0;
  private peakPressure = 0;

  /**
   * toWorld переводит экранные px в мировые координаты; scale — масштаб вида (экранных px на единицу холста);
   * (sx, sy) — первая точка касания.
   */
  constructor(pen: PenSettings, toWorld: (sx: number, sy: number) => Pt, scale: number, sx: number, sy: number) {
    this.pen = pen;
    this.toWorld = toWorld;
    this.scale = scale;
    const o = toWorld(sx, sy);
    this.ox = o.x;
    this.oy = o.y;
    this.filter.configure(pen.smoothing);
    this.taperLen = pen.taper * TAPER_LEN * pen.width;
    const tapRadius = Math.max(MIN_STEP * 2, Math.min(MAX_TAP_DRIFT, pen.width * scale * 1.25)) / scale;
    this.tapRadius2 = tapRadius * tapRadius;
  }

  get count(): number {
    return this.data.length / 3;
  }

  /** Очередной отсчёт пера: экранные координаты, нажатие 0..1, время в мс. */
  add(sx: number, sy: number, pressure: number, t: number): void {
    // Кончик штриха — несглаженное положение пера: линия на экране не отстаёт от курсора.
    const tip = this.toWorld(sx, sy);
    this.tipX = tip.x - this.ox;
    this.tipY = tip.y - this.oy;
    if (this.tapPoints && this.trackTap(this.tapPoints, pressure)) {
      this.lastSX = sx; this.lastSY = sy; this.pressure = pressure;
      return;
    }

    const f = this.filter.filter(sx, sy, t);
    this.pressure = this.started ? this.pressure + 0.5 * (pressure - this.pressure) : pressure;
    const w = this.pen.width * widthFactor(this.pen, this.pressure, this.filter.speed);
    this.tipW = w;
    if (!this.started || Math.hypot(f.x - this.lastSX, f.y - this.lastSY) >= MIN_STEP) {
      const q = this.toWorld(f.x, f.y);
      this.push(q.x - this.ox, q.y - this.oy, w);
      this.lastSX = f.x;
      this.lastSY = f.y;
      this.started = true;
    } else {
      // Перо почти стоит: точку не добавляем, но нажим учитываем — иначе точки выходят тонкими.
      const i = this.data.length - 1;
      const tw = w * this.startTaper(this.length);
      if (tw > this.data[i]) this.data[i] = tw;
    }
  }

  /** Пока жест умещается в области касания, сохраняем также след до сглаживания.
   * После явного оборота он становится осью штриха полной толщины под пером. */
  private trackTap(points: number[], pressure: number): boolean {
    const x = this.tipX, y = this.tipY;
    this.maxDrift2 = Math.max(this.maxDrift2, x * x + y * y);
    // Небольшая дуга может выйти за допуск одиночного тапа ещё до поворота обратно.
    if (this.maxDrift2 > LOOP_REACH ** 2 * this.tapRadius2) {
      this.tapPoints = null;
      if (this.dotEnd) this.filter.reset();
      return false;
    }
    this.peakPressure = Math.max(this.peakPressure, pressure);
    const w = this.dotWidth(pressure);
    const last = points.length - 3;
    if (last >= 0 && Math.hypot(x - points[last], y - points[last + 1]) * this.scale < MIN_STEP) {
      points[last + 2] = Math.max(points[last + 2], w);
    } else {
      if (!this.dotEnd && points.length === TAP_WINDOW * 3) points.splice(0, 3);
      points.push(x, y, w);
      if (!this.dotEnd) {
        const first = loopStart(points, this.scale);
        if (first < 0) return false;
        this.data.length = 0;
        this.data.push(...points.slice(first));
        this.tapPoints = this.data;
      }
    }
    if (this.tapPoints !== this.data) return false;
    this.dotEnd = this.data.length;
    this.tipW = w;
    return true;
  }

  private dotWidth(pressure: number): number {
    return this.pen.width * Math.max(1, widthFactor(this.pen, pressure, 0));
  }

  /**
   * Контур для показа во время рисования: принятые точки, затем кончик под пером
   * и, если есть, предсказанные точки (extra — тройки x, y, w в локальных координатах).
   */
  previewLoops(extra?: ArrayLike<number>): Loops {
    const keep = this.data.length;
    this.pushTip();
    if (extra) for (let i = 0; i < extra.length; i++) this.data.push(extra[i]);
    const loops = strokeOutline(this.data);
    this.data.length = keep;
    return loops;
  }

  /** Копия предпросмотра для штрихового режима и маркера; данные строителя не меняются. */
  previewPoints(extra?:ArrayLike<number>):Float32Array {
    const keep=this.data.length;this.pushTip();
    if(extra)for(let i=0;i<extra.length;i++)this.data.push(extra[i]);
    const points=Float32Array.from(this.data);this.data.length=keep;return points;
  }

  /** Толщина линии под пером сейчас (для предсказанных точек). */
  get tipWidth(): number {
    return this.tipW;
  }

  /** Завершить штрих. Возвращает точки готового объекта или null, если рисовать нечего. */
  finish(): Float32Array | null {
    if (!this.started) return null;
    if (!this.dotEnd && this.maxDrift2 <= this.tapRadius2) {
      // Короткий пик реального нажима может увеличить точку. Сужение концов,
      // скорость дрожи и слабое касание не уменьшают её ниже выбранной толщины.
      return Float32Array.of(this.data[0], this.data[1], this.dotWidth(this.peakPressure));
    }
    this.pushTip();
    if (this.taperLen > 0 && this.tapPoints !== this.data) this.taperEnd();
    return simplify(this.data, SIMPLIFY_TOL / this.scale);
  }

  private push(x: number, y: number, w: number): void {
    const n = this.data.length;
    if (n > 0) this.length += Math.hypot(x - this.data[n - 3], y - this.data[n - 2]);
    this.data.push(x, y, w * this.startTaper(this.length));
  }

  /** Довести линию до пера, если оно ушло от последней принятой точки. */
  private pushTip(): void {
    const n = this.data.length;
    if (n === 0) return;
    const d = Math.hypot(this.tipX - this.data[n - 3], this.tipY - this.data[n - 2]);
    if (d * this.scale < 0.05) return;
    const w = this.tipW * this.startTaper(this.length + d);
    this.data.push(this.tipX, this.tipY, w);
  }

  private startTaper(dist: number): number {
    return this.taperLen > 0 && !this.dotEnd ? taperScale(dist / this.taperLen) : 1;
  }

  private taperEnd(): void {
    const d = this.data;
    let dist = 0;
    for (let i = d.length - 3; i >= this.dotEnd; i -= 3) {
      if (i < d.length - 3) dist += Math.hypot(d[i + 3] - d[i], d[i + 4] - d[i + 1]);
      if (dist >= this.taperLen) break;
      d[i + 2] *= taperScale(dist / this.taperLen);
    }
  }
}
