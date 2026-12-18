// Упругое перо. Ход вниз раскрывает перо, обратный ход оставляет тонкую линию.
// В документ попадают обычные тройки x, y, w с уже рассчитанной толщиной.
import { NIB_ACROSS, NIB_DOWN, type FountainBrush } from './brush.ts';
import type { Pt } from './geom.ts';
import { simplifyTail } from './simplify.ts';

/** Отпечаток из SVG версии 12, в которой сохранялся только угол площадки. */
export const LEGACY_NIB_ASPECT = .22;
const NIB_UP = .2;
const MAX_SMOOTHING_PX = 8;
const BLADE_OFFSET = 12 * Math.PI / 180;
const IMPRINT_TOL = .04;

/** У острого пера подъём и пологие связки остаются волосными. На ножках
 * букв близкие углы дают почти одинаковую ширину. На обеих границах
 * производная равна нулю, чтобы не было ступеньки на переходе к овалу. */
function pointedWidth(pull: number): number {
  const t = Math.max(0, (pull - .4) / .6);
  return NIB_ACROSS + (NIB_DOWN - NIB_ACROSS) * t*t*(3 - 2*t);
}

/** Направление последнего реального шага и касательная в его конце. */
interface NibMotion {
  dx: number;
  dy: number;
  length: number;
  tx: number;
  ty: number;
}

export class FountainNib {
  readonly angle: number;
  readonly aspect: number;
  private readonly axis: Pt;
  private readonly blade: Pt;
  private readonly scale: number;
  private readonly contrast: number;
  private readonly pointed: boolean;
  private readonly fineOpening: number;
  private readonly smoothingLength: number;
  private contactX = 0;
  private contactY = 0;
  private readonly bias: number;
  private flex: number;
  private opening: number;
  private x = 0;
  private y = 0;
  private motion?: NibMotion;

  constructor(settings: FountainBrush, toWorld: (x: number, y: number) => Pt, scale: number, sx: number, sy: number) {
    const start = toWorld(sx, sy);
    const direction = (angle: number): Pt => {
      const p = toWorld(sx + Math.cos(angle), sy + Math.sin(angle));
      const dx = p.x - start.x, dy = p.y - start.y, length = Math.hypot(dx, dy);
      return {x: dx / length, y: dy / length};
    };
    const slant = settings.slant * Math.PI / 180;
    this.axis = direction(Math.PI / 2 + slant);
    this.blade = direction(slant - BLADE_OFFSET);
    this.angle = Math.atan2(this.blade.y, this.blade.x);
    this.contrast = settings.contrast;
    this.pointed = !!settings.pointed;
    this.aspect = 1 - .35 * this.contrast;
    this.fineOpening = 1 - .75*this.contrast;
    this.smoothingLength = MAX_SMOOTHING_PX * settings.smoothing ** 2 / scale;
    this.flex = this.opening = this.fineOpening;
    this.bias = Math.min(this.aspect, .78*this.contrast);
    this.scale = scale;
  }

  /** На тонком штрихе работает самое остриё. При раскрытии округлое плечо
   * растёт в сторону держателя. Нижний край остаётся возле волосной линии.
   * Смещение зависит лишь от размера самого отпечатка и записывается в ось. */
  private imprint(points: number[], x: number, y: number, width: number, opening: number): void {
    const shift = this.bias * width/2 * Math.max(0, opening - this.fineOpening);
    points.push(x + this.blade.y*shift, y - this.blade.x*shift, width*opening);
  }

  /** Сглаживаем по пройденному расстоянию в экранных пикселях. Короткие
   * колебания усредняются, длинный шаг доходит до руки. При паузе меняется только нажим. */
  add(points: number[], x: number, y: number, width: number, previousWidth: number): void {
    const dx = x - this.contactX, dy = y - this.contactY, length = Math.hypot(dx, dy);
    this.contactX = x;
    this.contactY = y;
    if (!length && points.length) {
      if (width !== previousWidth) this.imprint(points, this.x, this.y, width, this.opening);
      return;
    }
    const retain = this.motion && this.smoothingLength > 0 ? Math.exp(-length/this.smoothingLength) : 0;
    const first = points.length / 3 - 1;
    this.append(points, x + (this.x-x)*retain, y + (this.y-y)*retain, width, previousWidth);
    // Упругость и касательную считаем по всем отпечаткам. Только после этого
    // сокращаем промежуток между соседними событиями, оставляя оба конца.
    // Допуск ограничен и на экране, и на холсте, и 5 % ширины тончайшего отпечатка.
    if (first >= 0 && points.length > 3 * (first + 2)) {
      let tol = IMPRINT_TOL / Math.max(1, this.scale);
      for (let i = 3*first + 2; i < points.length; i += 3) tol = Math.min(tol, .05 * points[i]);
      simplifyTail(points, first, tol);
    }
  }

  /** Интерполируем только новый шаг. Обе касательные берём из уже полученных
   * движений, так что при следующем событии дуга остаётся на месте. */
  private append(points: number[], x: number, y: number, width: number, previousWidth: number): void {
    const x0 = this.x, y0 = this.y, motion = this.motion;
    if (!points.length || (x === x0 && y === y0)) {
      if (!points.length || width !== previousWidth) this.imprint(points, x, y, width, this.opening);
      this.x = x;
      this.y = y;
      return;
    }
    const length = Math.hypot(x - x0, y - y0), dx = (x - x0)/length, dy = (y - y0)/length;
    let endSlope = 0, lastWidth = previousWidth;
    // Пологая дуга продолжает предыдущую касательную. Резкая смена
    // направления сохраняет угол; скачок между редкими событиями остаётся прямым.
    if (motion && length <= 3 * motion.length && dx*motion.tx + dy*motion.ty > .60) {
      const startSlope = (dx*motion.ty - dy*motion.tx) / (dx*motion.tx + dy*motion.ty);
      endSlope = (motion.dx*dy - motion.dy*dx) * length / (length + motion.length);
      const bend = length * this.scale * (Math.abs(startSlope) + Math.abs(endSlope));
      const steps = Math.min(12, Math.ceil(Math.sqrt(bend / .4)));
      for (let k = 1; k < steps; k++) {
        const t = k / steps;
        const offset = length*t*(1-t)*(startSlope*(1-t) - endSlope*t);
        const w = previousWidth + (width - previousWidth)*t;
        this.deposit(points, x0 + (x-x0)*t - dy*offset, y0 + (y-y0)*t + dx*offset, w, lastWidth);
        lastWidth = w;
      }
    }
    this.deposit(points, x, y, width, lastWidth);
    const norm = Math.hypot(1, endSlope);
    this.motion = {dx, dy, length, tx: (dx - dy*endSlope)/norm, ty: (dy + dx*endSlope)/norm};
  }

  private deposit(points: number[], x: number, y: number, width: number, previousWidth: number): void {
    const dx = x - this.x, dy = y - this.y;
    const distance = Math.hypot(dx, dy), opening = this.opening;
    const pull = (dx * this.axis.x + dy * this.axis.y) / distance;
    // Поперечный ход — волосная линия. При движении на себя створки расходятся.
    const acrossBlade = (dx * this.blade.y - dy * this.blade.x) / distance;
    const footprint = Math.sqrt(this.aspect ** 2 + (1 - this.aspect ** 2) * acrossBlade ** 2);
    // Величины задают видимую толщину поперёк движения. Деление на проекцию
    // площадки сохраняет тонкий росчерк и на горизонтали, и на подъёме.
    const directionalWidth = this.pointed ? pointedWidth(pull)
      : NIB_ACROSS + ((pull > 0 ? NIB_DOWN : NIB_UP) - NIB_ACROSS)*pull*pull;
    const target = (1 + this.contrast*(directionalWidth - 1)) / footprint;
    // Упругий отклик второго порядка по длине пути. При развороте сначала
    // меняется изгиб пера, затем ширина отпечатка. Точное решение на отрезке
    // даёт одинаковое раскрытие при одном длинном или нескольких коротких шагах.
    // У острого пера створки сходятся раньше, пока рука ещё огибает низ петли.
    const release = this.pointed ? .45 : .6;
    const response = Math.max(.65 / this.scale, .65 * (width + previousWidth) / 2) * (target < this.flex ? release : 1);
    const flexDelta = this.flex - target;
    const openingAt = (u: number) => target + (opening - target + flexDelta*u)*Math.exp(-u);
    const u = distance/response;
    // На редком вводе и внутри длинного шага сохраняем изгиб обоих краёв.
    if (Math.max(Math.abs(target - opening), Math.abs(flexDelta)) > .015) {
      for (let step = .5; step < u && step <= 8; step += .5) {
        const t = step/u;
        this.imprint(points, this.x + dx*t, this.y + dy*t, previousWidth + (width - previousWidth)*t, openingAt(step));
      }
    }
    this.opening = openingAt(u);
    this.flex = target + flexDelta*Math.exp(-u);
    this.imprint(points, x, y, width, this.opening);
    this.x = x;
    this.y = y;
  }
}
