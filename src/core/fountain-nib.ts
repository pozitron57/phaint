// Упругое перо. Ход вниз раскрывает перо, обратный ход оставляет тонкую линию.
// В документ попадают обычные тройки x, y, w с уже рассчитанной толщиной.
import type { Pt } from './geom.ts';

export class FountainNib {
  private axis: Pt;
  private response: number;

  constructor(start: Pt, pull: Pt, width: number, scale: number) {
    // Направление руки на планшете выражено в координатах повёрнутого холста.
    const dx = pull.x - start.x, dy = pull.y - start.y;
    const length = Math.hypot(dx, dy);
    this.axis = {x: dx / length, y: dy / length};
    this.response = Math.max(.65 / scale, .55 * width);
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
