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

export const WIDTH_MIN = 1;
export const WIDTH_MAX = 100;

export function normalizeWidth(width: number): number {
  return Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, Math.round(width)));
}

/** Множитель толщины от нажатия p (0..1) и скорости v (экранные px/с). При среднем нажатии равен 1. */
export function widthFactor(s: PenSettings, p: number, v: number): number {
  const gamma = Math.pow(3, s.curve);
  const pc = Math.pow(Math.min(1, Math.max(0, p)), gamma);
  let f = 1 - s.pressure + 2 * s.pressure * pc;
  if (s.speed > 0) f *= 1 - 0.6 * s.speed * Math.min(1, v / 1500);
  return Math.max(0.12, f);
}

/** Старые штрихи за пределами шкалы можно менять только в сторону шкалы. */
export function stepWidth(w: number, dir: 1 | -1): number {
  if ((dir > 0 && w >= WIDTH_MAX) || (dir < 0 && w <= WIDTH_MIN)) return w;
  return normalizeWidth(w + dir);
}
