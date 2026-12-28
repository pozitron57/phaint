// Настройки ручки и пера, перевод нажима в толщину линии.

export interface PenSettings {
  /** Середина диапазона в единицах холста. По ней считаются курсор и шаг штрихов. */
  width: number;
  color: string;
  /** Половина размаха в долях width. Вместе с width задаёт обе границы. */
  pressure: number;
  /** Жёсткость ручки. При нуле толщина линейно зависит от рабочего нажима. */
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
  /** Базовая ширина отпечатка. Раскрывшееся перо оставляет более широкий след. */
  width: number;
  pressure: number;
  curve: number;
  contrast: number;
  slant: number;
  /** 0..1 — сглаживание траектории пера на планшете. */
  smoothing: number;
}

export type WritingSettings = PenSettings | FountainSettings;

export const WIDTH_MIN = 0.3;
export const WIDTH_MAX = 60;

// Прежняя ручка могла дать двойную толщину. Нижний предел совпадает с контуром пера.
export const PEN_MIN = .05;
export const PEN_MAX = 2 * WIDTH_MAX;
// У ручки D и пера F одинаковые пределы жёсткости и зеркальные половины шкалы.
export const PEN_CURVE_LIMIT = 1.8;
export interface PenRange { min: number; max: number }

// Толщина прямого хода поперёк пера и вдоль направления раскрытия
// при полном контрасте, в долях базовой ширины отпечатка.
export const NIB_ACROSS = .1, NIB_DOWN = 1.8;
export const NIB_MIN_RATIO = NIB_ACROSS / NIB_DOWN;

function nibBroadFactor(contrast: number): number {
  return 1 + (NIB_DOWN - 1) * contrast;
}

export function broadFactor(s: WritingSettings): number {
  return 'contrast' in s ? nibBroadFactor(s.contrast) : 1;
}

export function thinRatio(s: FountainSettings): number {
  return (1 - (1 - NIB_ACROSS) * s.contrast) / broadFactor(s);
}

function contrastForRatio(ratio: number): number {
  ratio = Math.min(1, Math.max(NIB_MIN_RATIO, ratio));
  return (1 - ratio) / (1 - NIB_ACROSS + (NIB_DOWN - 1) * ratio);
}

export function setThinRatio(s: FountainSettings, ratio: number): void {
  const broad = s.width * broadFactor(s);
  s.contrast = contrastForRatio(ratio);
  s.width = broad / broadFactor(s);
}

export function penLimit(s: WritingSettings): number {
  return 'contrast' in s ? PEN_MAX * NIB_DOWN : PEN_MAX;
}

/** В профиле остаётся одна пара чисел. Убираем погрешность обратного пересчёта
 * границ, чтобы при перетаскивании одной ручки не плыла другая. */
export function penRange(s: WritingSettings): PenRange {
  const bound = (w: number) => Math.round(w * 1e9) / 1e9;
  const width = s.width * broadFactor(s);
  return {min: bound(width * (1 - s.pressure)), max: bound(width * (1 + s.pressure))};
}

function rangeFields(min: number, max: number, factor: number) {
  return {width: (min + max) / (2 * factor), pressure: (max - min) / (max + min)};
}

export function setPenRange(s: WritingSettings, min: number, max: number): void {
  const limit = penLimit(s);
  min = Math.max(PEN_MIN, Math.min(limit, min));
  max = Math.max(min, Math.min(limit, max));
  Object.assign(s, rangeFields(min, max, broadFactor(s)));
}

// Одни и те же параметры для нового профиля и сброса отдельного инструмента в B.
export const DEFAULT_PEN = {...rangeFields(1.4, 6, 1), curve: .82, smoothing: .39, taper: 0, speed: 0};
export const DEFAULT_PREDICTION = false;
// В мелком связном письме даже при сильном нажиме должен оставаться просвет в петлях.
const defaultContrast = contrastForRatio(.20);
export const DEFAULT_FOUNTAIN = {
  ...rangeFields(2.2, 5.6, nibBroadFactor(defaultContrast)),
  contrast: defaultContrast, curve: .16, slant: 20, smoothing: .51,
};

// У Wacom первое касание уже даёт около 9 %. PointerEvent хранит нажим как Float32.
const LIGHT = .1, FIRM = .9;
function contactPressure(p: number): number {
  if (p <= Math.fround(LIGHT)) return LIGHT;
  if (p >= Math.fround(FIRM)) return FIRM;
  return p;
}

/** Усредняем мелкие колебания и возле границ. При быстром движении к границе
 * отставание не превышает половины оставшегося расстояния до неё. */
export function smoothPenPressure(previous: number, pressure: number): number {
  const p = contactPressure(pressure);
  const delta = contactPressure(previous) - p;
  return p + .5 * Math.max(p - FIRM, Math.min(p - LIGHT, delta));
}

/** Скорость в экранных пикселях в секунду уменьшает только прибавку к минимуму. */
export function penWidth(range: PenRange, curve: number, pressure: number, speedEffect = 0, speed = 0): number {
  const p = (contactPressure(pressure) - LIGHT) / (FIRM - LIGHT);
  // Линейно переходим к кубической кривой или её отражению. Наклон в пределах
  // рабочего нажима не выше 3, а при половине нажима все шаги ползунка равны.
  const extreme = curve < 0 ? 1 - (1 - p) ** 3 : p ** 3;
  const response = p + (extreme - p) * (Math.abs(curve) / PEN_CURVE_LIMIT);
  const factor = 1 - .6 * speedEffect * Math.min(1, Math.max(0, speed / 1500));
  return range.min + (range.max - range.min) * response * factor;
}

/** У края шкалы одна ручка останавливается, вторая продолжает двигаться. */
export function stepPenRange(s: WritingSettings, dir: 1 | -1): void {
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
