// Упругое перо. Ход вниз раскрывает перо, обратный ход оставляет тонкую линию.
// В документ попадают обычные тройки x, y, w с уже рассчитанной толщиной.
import type { Pt } from './geom.ts';

function unit(from: Pt, to: Pt): Pt {
  const dx = to.x - from.x, dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  return {x: dx / length, y: dy / length};
}

export class FountainNib {
  private readonly axis: Pt;
  private readonly edge: Pt;
  private readonly response: number;

  constructor(start: Pt, pull: Pt, edge: Pt, width: number, scale: number) {
    this.axis = unit(start, pull);
    this.edge = unit(start, edge);
    this.response = Math.max(.65 / scale, .55 * width);
  }

  /** Ведём внешнюю кромку от тонкой связки назад к ножке буквы.
   * Радиус отпечатка сохраняется, излишек у стыка уходит внутрь широкого хода.
   * Последний отпечаток всегда лежит в точке отрыва. */
  alignTurns(points: Float32Array): Float32Array {
    const last = points.length - 3;
    if (last < 3) return points;
    const knots: {at: number; point: number[]}[] = [];
    let nextX = points[last], nextY = points[last + 1], outer = points[last + 2] / 2;
    let rate = 0, exitLength = 0, onExit = false;
    for (let i = last - 3; i >= 0; i -= 3) {
      const x = points[i], y = points[i + 1], radius = points[i + 2] / 2;
      const dx = nextX - x, dy = nextY - y, distance = Math.hypot(dx, dy);
      const nextRadius = points[i + 5] / 2;
      const nextShift = nextRadius - outer;
      if (distance > 0) {
        const pull = (dx * this.axis.x + dy * this.axis.y) / distance;
        // На связке наружный край почти параллелен ходу пера. Вдоль ножки
        // допускаем больший уклон, распределяя поправку по её нижней части.
        rate = .09 + .13 * Math.max(0, pull) ** 2;
        onExit = pull < .6;
      }
      if (onExit) exitLength += distance;
      else if (nextShift === 0) exitLength = 0;
      // Первый короткий шаг за поворотом может уточнить уже видимый край
      // лишь на долю пройденного расстояния, в том числе при резком снятии нажима.
      const limit = Math.max(outer + distance * rate, radius - .65 * exitLength);
      if (nextShift > 0 && radius < limit && distance > 0) {
        // Пересечение продолжения кромки с исходным контуром на редких отсчётах.
        const t = nextShift / (limit - radius + nextShift);
        knots.push({at: i + 3, point: [nextX - dx * t, nextY - dy * t, 2 * (nextRadius + (radius - nextRadius) * t)]});
      }
      outer = onExit || nextShift > 0 ? Math.min(radius, limit) : radius;
      const shift = radius - outer;
      points[i] = x - shift * this.edge.x;
      points[i + 1] = y - shift * this.edge.y;
      nextX = x;
      nextY = y;
    }
    if (!knots.length) return points;
    const result = new Float32Array(points.length + 3 * knots.length);
    let start = 0, dest = 0;
    for (const {at, point} of knots.reverse()) {
      result.set(points.subarray(start, at), dest);
      dest += at - start;
      result.set(point, dest);
      dest += 3;
      start = at;
    }
    result.set(points.subarray(start), dest);
    return result;
  }

  /** Продолжает только переданную ось. Живой кончик и прогноз могут пробовать ту же кисть на копии. */
  append(points: number[], x: number, y: number, width: number, previousWidth: number): void {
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
    const target = .28 + .07 * pull * pull + 1.25 * Math.max(0, pull) ** 2;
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
