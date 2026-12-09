// Настройки ручки и перевод нажатия в толщину линии.

export interface PenSettings {
  /** Середина диапазона в единицах холста. По ней считаются курсор и шаг штрихов. */
  width: number;
  color: string;
  /** Половина размаха в долях width. Вместе с width задаёт обе границы. */
  pressure: number;
  /** -1..1 — жёсткость ручки. При нуле толщина линейно зависит от нажима. */
  curve: number;
  /** 0..1 — сглаживание траектории. */
  smoothing: number;
  /** 0..1 — сужение концов штриха. */
  taper: number;
  /** 0..1 — быстрый штрих тоньше. */
  speed: number;
}

/** Параметры письма пером. Наклон задаёт направление широкого хода на планшете. */
export interface FountainSettings {
  width: number;
  pressure: number;
  contrast: number;
  slant: number;
}

export const DEFAULT_NIB_SLANT = 12;
export const WIDTH_MIN = 0.3;
export const WIDTH_MAX = 60;

// Прежняя ручка могла дать двойную толщину. Нижний предел совпадает с контуром пера.
export const PEN_MIN = .05;
export const PEN_MAX = 2 * WIDTH_MAX;
export interface PenRange { min: number; max: number }

/** В профиле остаётся одна пара чисел. Убираем погрешность обратного пересчёта
 * границ, чтобы при перетаскивании одной ручки не плыла другая. */
export function penRange(s: PenSettings): PenRange {
  const bound = (w: number) => Math.round(w * 1e9) / 1e9;
  return {min: bound(s.width * (1 - s.pressure)), max: bound(s.width * (1 + s.pressure))};
}

export function setPenRange(s: PenSettings, min: number, max: number): void {
  min = Math.max(PEN_MIN, Math.min(PEN_MAX, min));
  max = Math.max(min, Math.min(PEN_MAX, max));
  s.width = (min + max) / 2;
  s.pressure = (max - min) / (max + min);
}

/** Скорость в экранных пикселях в секунду уменьшает только прибавку к минимуму. */
export function penWidth(range: PenRange, curve: number, p: number, speedEffect = 0, speed = 0): number {
  const response = Math.min(1, Math.max(0, p)) ** (3 ** curve);
  const factor = 1 - .6 * speedEffect * Math.min(1, Math.max(0, speed / 1500));
  return range.min + (range.max - range.min) * response * factor;
}

/** У края шкалы одна ручка останавливается, вторая продолжает двигаться. */
export function stepPenRange(s: PenSettings, dir: 1 | -1): void {
  const {min, max} = penRange(s);
  const factor = dir > 0 ? 1.1 : 1 / 1.1;
  setPenRange(s, min * factor, max * factor);
}

/** Следующая толщина для клавиш «тоньше» / «толще»: шаг около 10 %. */
export function stepWidth(w: number, dir: 1 | -1): number {
  const next = dir > 0 ? w * 1.1 : w / 1.1;
  const rounded = Math.round(next * 20) / 20;
  const moved = rounded === w ? w + dir * 0.05 : rounded;
  return Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, Math.round(moved * 100) / 100));
}
