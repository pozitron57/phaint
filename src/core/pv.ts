// Ветвь pV^γ = const в системе координат рисунка. После касания фигура хранит свой ноль и базис.
import { matApply, type Mat, type Pt } from './geom.ts';
import type { Obj } from './types.ts';

export interface PvArc {
  /** Координата пересечения с биссектрисой. Обе границы заданы как V / diagonal. */
  diagonal: number;
  start: number;
  end: number;
}

export interface PvAxes {
  frame: Mat;
  width: number;
  height: number;
}

/** Длины стрелок ограничивают подсказку. Единица длины по каждой оси — единица холста. */
export function pvAxes(o: Obj | null | undefined): PvAxes | undefined {
  if (o?.kind !== 'stroke' || o.shape?.kind !== 'coordinates') return;
  const {frame, length, height} = o.shape;
  const x = {x: frame.a * length, y: frame.b * length};
  const y = {x: frame.c * height, y: frame.d * height};
  const w = Math.hypot(x.x, x.y), h = Math.hypot(y.x, y.y);
  if (w < 1e-6 || h < 1e-6) return;
  return {
    frame: {a: x.x/w, b: x.y/w, c: y.x/h, d: y.y/h, e: o.ox + frame.e, f: o.oy + frame.f},
    width: w, height: h,
  };
}

export function pvThrough(p: Pt, gamma: number): PvArc | undefined {
  if (p.x <= 1e-6 || p.y <= 1e-6) return;
  const diagonal = p.x * (p.y / p.x) ** (1 / (gamma + 1));
  const start = p.x / diagonal;
  return {diagonal, start, end: start};
}

export function pvPoint(diagonal: number, gamma: number, ratio: number): Pt {
  return {x: diagonal * ratio, y: diagonal * ratio ** -gamma};
}

export function pvPoints(arc: PvArc, gamma: number, frame: Mat, width: number): Float32Array {
  const {start, end, diagonal} = arc;
  const span = Math.log(end / start);
  const n = Math.min(1024, Math.max(8, Math.ceil(Math.abs(span) * gamma * 40)));
  const pts = new Float32Array((n + 1) * 3);
  for (let i = 0; i <= n; i++) {
    const ratio = i === n ? end : start * Math.exp(span * i/n);
    const p = pvPoint(diagonal, gamma, ratio);
    const q = matApply(frame, p.x, p.y);
    pts[3*i] = q.x;
    pts[3*i+1] = q.y;
    pts[3*i+2] = width;
  }
  return pts;
}

/** Ближайшая к перу точка ветви. Вблизи вертикальной асимптоты движение по Y так же
 * устойчиво, как по X на пологом участке. Расстояние учитывает растяжение фигуры в X. */
export function nearestPvRatio(p: Pt, diagonal: number, gamma: number, frame: Mat): number {
  const x = p.x / diagonal, y = p.y / diagonal;
  const distance = (t: number) => {
    const dx = Math.exp(t) - x, dy = Math.exp(-gamma*t) - y;
    return (frame.a*dx + frame.c*dy)**2 + (frame.b*dx + frame.d*dy)**2;
  };
  // Точка (1,1) даёт верхнюю оценку расстояния. В логарифмическом масштабе
  // находим лучший из возможных минимумов, затем уточняем его на соседних отрезках.
  const inverseNorm = Math.hypot(frame.a,frame.b,frame.c,frame.d) / Math.abs(frame.a*frame.d-frame.b*frame.c);
  const limit = Math.log(Math.max(1, x, y) + Math.sqrt(distance(0)) * inverseNorm);
  const step = (limit + limit/gamma) / 48;
  let best = 0, min = distance(0);
  for (let i = 0; i <= 48; i++) {
    const t = i*step - limit/gamma, d = distance(t);
    if (d < min) { min = d; best = t; }
  }
  let lo = best - step, hi = best + step;
  for (let i = 0; i < 52; i++) {
    const a = (2*lo+hi)/3, b = (lo+2*hi)/3;
    if (distance(a) < distance(b)) hi = b;
    else lo = a;
  }
  return Math.exp((lo+hi)/2);
}

/** Абсцисса пересечения в общих осях, в том числе между узлами сетки. */
export function pvIntersection(d1: number, g1: number, d2: number, g2: number): number | undefined {
  if (g1 === g2) return;
  const x = Math.exp(((1+g1)*Math.log(d1) - (1+g2)*Math.log(d2)) / (g1-g2));
  if (Number.isFinite(x) && x > 0) return x;
}
