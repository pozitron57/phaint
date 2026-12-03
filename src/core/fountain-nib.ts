// Упругое перо. Ход вниз раскрывает перо, обратный ход оставляет тонкую линию.
// В документ попадают обычные тройки x, y, w с уже рассчитанной толщиной.
import type { Pt } from './geom.ts';

/** Отношение толщины рабочей площадки пера к её ширине. */
export const NIB_ASPECT = .22;

/** Направление последнего реального шага и касательная в его конце. */
export interface NibMotion {
  dx: number;
  dy: number;
  length: number;
  tx: number;
  ty: number;
  meanX: number;
  meanY: number;
}

export class FountainNib {
  readonly angle: number;
  private readonly axis: Pt;
  private readonly blade: Pt;
  private readonly response: number;
  private readonly scale: number;

  constructor(start: Pt, pull: Pt, blade: Pt, width: number, scale: number) {
    const unit = (p: Pt) => {
      const dx = p.x - start.x, dy = p.y - start.y, length = Math.hypot(dx, dy);
      return {x: dx / length, y: dy / length};
    };
    this.scale = scale;
    this.axis = unit(pull);
    this.blade = unit(blade);
    this.angle = Math.atan2(this.blade.y, this.blade.x);
    this.response = Math.max(.65 / scale, .55 * width);
  }

  /** Интерполируем только новый шаг. Обе касательные берём из уже полученных
   * движений, так что при следующем событии дуга остаётся на месте. */
  append(points: number[], x: number, y: number, width: number, previousWidth: number,
    motion?: NibMotion): NibMotion | undefined {
    const i = points.length - 3, x0 = points[i], y0 = points[i + 1];
    if (i < 0 || (x === x0 && y === y0)) {
      this.deposit(points, x, y, width, previousWidth);
      return motion;
    }
    const length = Math.hypot(x - x0, y - y0), dx = (x - x0)/length, dy = (y - y0)/length;
    // На прямой среднее направление имеет единичную длину. В маленькой петле
    // направления частично гасят друг друга, и широкая сторона меньше заплывает.
    const retain = Math.exp(-length / (3*this.response));
    const meanX = dx + ((motion?.meanX ?? dx) - dx)*retain;
    const meanY = dy + ((motion?.meanY ?? dy) - dy)*retain;
    const turn = 1 - meanX*meanX - meanY*meanY;
    const spread = 1 - .70*turn*turn;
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
        this.deposit(points, x0 + (x-x0)*t - dy*offset, y0 + (y-y0)*t + dx*offset, w, lastWidth, spread);
        lastWidth = w;
      }
    }
    this.deposit(points, x, y, width, lastWidth, spread);
    const norm = Math.hypot(1, endSlope);
    return {dx, dy, length, meanX, meanY, tx: (dx - dy*endSlope)/norm, ty: (dy + dx*endSlope)/norm};
  }

  private deposit(points: number[], x: number, y: number, width: number, previousWidth: number, spread = 1): void {
    const i = points.length - 3;
    if (i < 0) {
      points.push(x, y, width * .50);
      return;
    }
    const dx = x - points[i], dy = y - points[i + 1];
    const distance = Math.hypot(dx, dy);
    const startWidth = points[i + 2];
    const opening = startWidth / previousWidth;
    if (distance === 0) {
      if (width !== previousWidth) points.push(x, y, width * opening);
      return;
    }

    const pull = (dx * this.axis.x + dy * this.axis.y) / distance;
    // Поперечный ход — волосная линия. При движении на себя створки расходятся.
    const acrossBlade = (dx * this.blade.y - dy * this.blade.x) / distance;
    const footprint = Math.sqrt(NIB_ASPECT ** 2 + (1 - NIB_ASPECT ** 2) * acrossBlade ** 2);
    // Даже при движении вдоль узкой кромки волосная линия остаётся читаемой.
    const hairline = (.28 + .07 * pull * pull) / Math.max(.48, footprint);
    const target = hairline + 1.25 * spread * Math.max(0, pull) ** 2;
    const response = this.response * (target < opening ? .65 : 1);
    const openingAt = (d: number) => target + (opening - target) * Math.exp(-d / response);
    // Даже при двух далёких отсчётах переход занимает всего несколько толщин пера.
    if (Math.abs(target - opening) > .04) {
      for (let d = response; d < distance && d <= 3 * response; d += 2 * response) {
        const t = d / distance;
        points.push(points[i] + dx * t, points[i + 1] + dy * t,
          (previousWidth + (width - previousWidth) * t) * openingAt(d));
      }
    }
    points.push(x, y, width * openingAt(distance));
  }
}
