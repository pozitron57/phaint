// Настройки ручки и перевод нажатия в толщину линии.

export interface PenSettings {
  /** Базовая толщина в единицах холста (пиксели при масштабе 100 %). */
  width: number;
  color: string;
  /** 0..1 — насколько нажатие меняет толщину. 0 — линия постоянной толщины. */
  pressure: number;
  /** -1..1 — отклик на нажатие: меньше нуля мягче (толще при слабом нажиме), больше — жёстче. */
  curve: number;
  /** 0..1 — сглаживание траектории. */
  smoothing: number;
  /** 0..1 — сужение концов штриха. */
  taper: number;
  /** 0..1 — быстрый штрих тоньше. */
  speed: number;
}

export const WIDTH_MIN = 0.3;
export const WIDTH_MAX = 60;
export const MARKER_WIDTH_MAX = 240;
export const DEFAULT_WIDTH = 2.6;
export const DEFAULT_MARKER_WIDTH = 48;
const WIDTH_DIVISIONS = 20;
export const WIDTH_STEP = 1 / WIDTH_DIVISIONS;

// Строим прежние шаги около 10 % один раз от стандартной толщины. Целые деления
// по 0,05 дают точные остановки ползунка. Предельная толщина фигур входит и в ряд маркера.
const onSlider = (width: number) => Math.round(width * WIDTH_DIVISIONS) / WIDTH_DIVISIONS;
const widthLevels = [DEFAULT_WIDTH];
for (let width = DEFAULT_WIDTH; width > WIDTH_MIN;) {
  width = Math.max(WIDTH_MIN, onSlider(width / 1.1));
  widthLevels.unshift(width);
}
for (const limit of [DEFAULT_MARKER_WIDTH, WIDTH_MAX, MARKER_WIDTH_MAX]) {
  let width = widthLevels.at(-1)!;
  while (width < limit) {
    width = Math.min(limit, onSlider(width * 1.1));
    widthLevels.push(width);
  }
}

/** Множитель толщины от нажатия p (0..1) и скорости v (экранные px/с). При среднем нажатии равен 1. */
export function widthFactor(s: PenSettings, p: number, v: number): number {
  const gamma = Math.pow(3, s.curve);
  const pc = Math.pow(Math.min(1, Math.max(0, p)), gamma);
  let f = 1 - s.pressure + 2 * s.pressure * pc;
  if (s.speed > 0) f *= 1 - 0.6 * s.speed * Math.min(1, v / 1500);
  return Math.max(0.12, f);
}

/** Из произвольного значения ползунка идём к ближайшей остановке в сторону клавиши.
 * У выбранного штриха толщина хранится в Float32Array, сравниваем в той же точности. */
export function stepWidth(width: number, dir: 1 | -1, max = WIDTH_MAX): number {
  const current = Math.fround(width);
  if (dir > 0) {
    if (current >= max) return width;
    return Math.min(max, widthLevels.find(level => Math.fround(level) > current) ?? max);
  }
  if (current <= Math.fround(WIDTH_MIN)) return width;
  return widthLevels.findLast(level => level <= max && Math.fround(level) < current) ?? WIDTH_MIN;
}
