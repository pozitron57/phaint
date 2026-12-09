// Упругое перо. Ход вниз раскрывает перо, обратный ход оставляет тонкую линию.
// В документ попадают обычные тройки x, y, w с уже рассчитанной толщиной.
import { DEFAULT_NIB_SLANT, NIB_ACROSS, NIB_DOWN, type FountainSettings } from './brush.ts';
import { PointFilter } from './filter.ts';
import type { Pt } from './geom.ts';

/** Отпечаток из SVG версии 12, в которой сохранялся только угол площадки. */
export const LEGACY_NIB_ASPECT = .22;
const NIB_UP = .2;

/** Направление последнего реального шага и касательная в его конце. */
interface NibMotion {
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
  readonly aspect: number;
  private readonly axis: Pt;
  private readonly blade: Pt;
  private readonly response: number;
  private readonly scale: number;
  private readonly contrast: number;
  private readonly fineOpening: number;
  private readonly contactRadius: number;
  private readonly filter = new PointFilter();
  private contactX = 0;
  private contactY = 0;
  private readonly bias: number;
  private opening: number;
  private x = 0;
  private y = 0;
  private motion?: NibMotion;

  constructor(settings: FountainSettings, toWorld: (x: number, y: number) => Pt, scale: number, sx: number, sy: number) {
    const start = toWorld(sx, sy);
    const direction = (angle: number): Pt => {
      const p = toWorld(sx + Math.cos(angle), sy + Math.sin(angle));
      const dx = p.x - start.x, dy = p.y - start.y, length = Math.hypot(dx, dy);
      return {x: dx / length, y: dy / length};
    };
    const slant = settings.slant * Math.PI / 180;
    this.axis = direction(Math.PI / 2 + slant);
    this.blade = direction(slant - DEFAULT_NIB_SLANT * Math.PI / 180);
    this.angle = Math.atan2(this.blade.y, this.blade.x);
    this.contrast = settings.contrast;
    this.aspect = 1 - .35 * this.contrast;
    this.fineOpening = 1 - .75*this.contrast;
    // Радиус вписанного круга самого тонкого отпечатка на единицу ширины.
    this.contactRadius = this.aspect*(1 - (1 - NIB_ACROSS)*this.contrast)/2;
    this.filter.configure(.34);
    this.opening = this.fineOpening;
    this.bias = Math.min(this.aspect, .78*this.contrast);
    this.scale = scale;
    this.response = Math.max(.65 / scale, .55 * settings.width);
  }

  /** На тонком штрихе работает самое остриё. При раскрытии округлое плечо
   * растёт в сторону держателя. Нижний край остаётся возле волосной линии.
   * Смещение зависит лишь от размера самого отпечатка и записывается в ось. */
  private imprint(points: number[], x: number, y: number, width: number, opening: number): void {
    const shift = this.bias * width/2 * Math.max(0, opening - this.fineOpening);
    points.push(x + this.blade.y*shift, y - this.blade.x*shift, width*opening);
  }

  /** Сглаживание ограничено пятном контакта. След остаётся под рукой даже на
   * тонкой связке. При остановке повторный отсчёт меняет только нажим. */
  add(points: number[], x: number, y: number, width: number, previousWidth: number, time: number): void {
    if (points.length && x === this.contactX && y === this.contactY) {
      if (width !== previousWidth) this.imprint(points, this.x, this.y, width, this.opening);
      return;
    }
    const p = this.filter.filter(x*this.scale, y*this.scale, time);
    const dx = p.x/this.scale - x, dy = p.y/this.scale - y;
    const lag = Math.hypot(dx, dy), radius = width*this.contactRadius;
    const step = Math.hypot(x - this.contactX, y - this.contactY);
    if (points.length && step > 8*this.response) {
      // После пропуска отсчётов прямая связка соединяет именно точки руки.
      this.append(points, this.contactX, this.contactY, previousWidth, previousWidth);
      this.append(points, x, y, width, previousWidth);
    } else {
      const k = lag > radius ? radius/lag : 1;
      this.append(points, x + k*dx, y + k*dy, width, previousWidth);
    }
    this.contactX = x;
    this.contactY = y;
  }

  release(points: number[], x: number, y: number, width: number): void {
    if (x !== this.contactX || y !== this.contactY) this.append(points, x, y, width, width);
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
    // На прямой среднее направление имеет единичную длину. В маленькой петле
    // направления частично гасят друг друга, и широкая сторона меньше заплывает.
    const reversal = motion && dx*motion.meanX + dy*motion.meanY < -.18;
    const retain = reversal ? 0 : Math.exp(-length / (3*this.response));
    const meanX = dx + ((motion?.meanX ?? dx) - dx)*retain;
    const meanY = dy + ((motion?.meanY ?? dy) - dy)*retain;
    const turn = 1 - meanX*meanX - meanY*meanY;
    const spread = 1 - .65*turn;
    // Короткое отклонение на дуге цифры само по себе не раскрывает створки.
    // После явного разворота новая ножка буквы сразу получает свой ход.
    const meanPull = meanX*this.axis.x + meanY*this.axis.y;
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
        this.deposit(points, x0 + (x-x0)*t - dy*offset, y0 + (y-y0)*t + dx*offset, w, lastWidth, meanPull, spread);
        lastWidth = w;
      }
    }
    this.deposit(points, x, y, width, lastWidth, meanPull, spread);
    const norm = Math.hypot(1, endSlope);
    this.motion = {dx, dy, length, meanX, meanY, tx: (dx - dy*endSlope)/norm, ty: (dy + dx*endSlope)/norm};
  }

  private deposit(points: number[], x: number, y: number, width: number, previousWidth: number, meanPull: number, spread: number): void {
    const dx = x - this.x, dy = y - this.y;
    const distance = Math.hypot(dx, dy), opening = this.opening;
    const pull = (dx * this.axis.x + dy * this.axis.y) / distance;
    // Поперечный ход — волосная линия. При движении на себя створки расходятся.
    const acrossBlade = (dx * this.blade.y - dy * this.blade.x) / distance;
    const footprint = Math.sqrt(this.aspect ** 2 + (1 - this.aspect ** 2) * acrossBlade ** 2);
    // Величины задают видимую толщину поперёк движения. Деление на проекцию
    // площадки сохраняет тонкий росчерк и на горизонтали, и на подъёме.
    const down = Math.max(0, Math.min(pull, meanPull + .12));
    const flex = NIB_ACROSS + (NIB_UP - NIB_ACROSS)*pull*pull + (NIB_DOWN - NIB_UP)*spread*down*down;
    const target = (1 + this.contrast*(flex - 1)) / footprint;
    const response = this.response * (target < opening ? .65 : 1);
    const openingAt = (d: number) => target + (opening - target) * Math.exp(-d / response);
    // Даже при двух далёких отсчётах переход занимает всего несколько толщин пера.
    if (Math.abs(target - opening) > .04) {
      for (let d = response; d < distance && d <= 3 * response; d += 2 * response) {
        const t = d / distance;
        this.imprint(points, this.x + dx*t, this.y + dy*t, previousWidth + (width - previousWidth)*t, openingAt(d));
      }
    }
    this.opening = openingAt(distance);
    this.imprint(points, x, y, width, this.opening);
    this.x = x;
    this.y = y;
  }
}
