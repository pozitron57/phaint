// Ветвь pV^γ = const в системе координат рисунка. После касания фигура хранит свой ноль и базис.
import { matApply, matInvert, type Mat, type Pt } from './geom.ts';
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
  negativeWidth: number;
  negativeHeight: number;
}

/** Длины полуосей ограничивают подсказку. Единица длины по каждой оси — единица холста. */
export function pvAxes(o: Obj | null | undefined): PvAxes | undefined {
  if (o?.kind !== 'stroke' || o.shape?.kind !== 'coordinates') return;
  const {frame, length, height, negativeAxes} = o.shape;
  const x = {x: frame.a * length, y: frame.b * length};
  const y = {x: frame.c * height, y: frame.d * height};
  const w = Math.hypot(x.x, x.y), h = Math.hypot(y.x, y.y);
  if (w < 1e-6 || h < 1e-6) return;
  return {
    frame: {a: x.x/w, b: x.y/w, c: y.x/h, d: y.y/h, e: o.ox + frame.e, f: o.oy + frame.f},
    width: w, height: h,
    negativeWidth: (negativeAxes?.x ?? 0) * Math.hypot(frame.a,frame.b),
    negativeHeight: (negativeAxes?.y ?? 0) * Math.hypot(frame.c,frame.d),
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

/** Точка задана в системе фигуры. Знаки храним в направлениях осей, чтобы
 * и в зеркальных четвертях возводить в дробную степень только положительное число. */
export function pvQuadrant(frame: Mat, p: Pt): Mat {
  if (p.x >= 0 && p.y >= 0) return frame;
  const sx = p.x < 0 ? -1 : 1, sy = p.y < 0 ? -1 : 1;
  return {...frame,a:frame.a*sx,b:frame.b*sx,c:frame.c*sy,d:frame.d*sy};
}

/** Смещение от места захвата сохраняет положение ручки даже при касании за край.
 * Переход через любую из осей отражает ветвь и её биссектрису. */
export function dragPvScale(frame: Mat, diagonal: number, delta: Pt) {
  const handle = matApply(frame,diagonal,diagonal);
  const x = handle.x+delta.x, y = handle.y+delta.y;
  frame = pvQuadrant(frame,matApply(matInvert(frame),x,y));
  // Проекция на биссектрису с учётом поворота и растяжения самой фигуры.
  const u = frame.a+frame.c, v = frame.b+frame.d;
  const d = ((x-frame.e)*u+(y-frame.f)*v)/(u*u+v*v);
  return {frame,diagonal:Math.max(1e-6,d)};
}

/** Точка дуги у биссектрисы. У одностороннего участка это один из концов. */
export function pvNearDiagonal({start,end}: PvArc): number {
  return Math.max(Math.min(start,end),Math.min(1,Math.max(start,end)));
}

/** Ограничиваем только жест жёлтой ручки. Матрица, окно и клетка даны в пикселях
 * устройства, поэтому граница продолжает совпадать с экраном при повороте холста. */
export function fitPvArc(arc: PvArc, gamma: number, frame: Mat, width: number, height: number, cell: number): PvArc | undefined {
  const margin = Math.min(1.5*cell, Math.min(width,height)/6);
  // Если между нулём и краем меньше нескольких клеток, оставляем место для переворота.
  const inset = (room: number) => room > 0 ? Math.min(margin,room/2) : margin;
  const left = inset(frame.e), top = inset(frame.f);
  const right = width-inset(width-frame.e), bottom = height-inset(height-frame.f);
  const near = pvNearDiagonal(arc);
  let min = 1e-6, max = Infinity;
  // Оставляем немного места между ручками в углу. При сдвиге вида ноль может
  // быть за окном, тогда у допустимого масштаба появляется и нижняя граница.
  const limit = (origin: number, speed: number, lo: number, hi: number) => {
    if (Math.abs(speed)<1e-12) {
      if (origin<lo || origin>hi) max = 0;
      return;
    }
    const gap = Math.min(margin/3,Math.abs(hi-origin)/4,Math.abs(lo-origin)/4);
    const a = (lo+gap-origin)/speed, b = (hi-gap-origin)/speed;
    min = Math.max(min,Math.min(a,b));
    max = Math.min(max,Math.max(a,b));
  };
  // Внутри должны остаться жёлтый квадрат и хотя бы ближайшая к нему точка дуги.
  for (const ratio of near===1 ? [1] : [1,near]) {
    const p = pvPoint(1,gamma,ratio);
    limit(frame.e,frame.a*p.x+frame.c*p.y,left,right);
    limit(frame.f,frame.b*p.x+frame.d*p.y,top,bottom);
  }
  if (min>max) return;
  const diagonal = Math.max(min,Math.min(max,arc.diagonal));
  const inside = (ratio: number) => {
    const p = pvPoint(diagonal,gamma,ratio), q = matApply(frame,p.x,p.y);
    return q.x>=left && q.x<=right && q.y>=top && q.y<=bottom;
  };
  // Дошедший до края конец скользит вдоль него. Ищем пересечение на самой
  // кривой, сохраняя оба направления рисования и точный показатель адиабаты.
  const trim = (ratio: number) => {
    if (inside(ratio)) return ratio;
    let good = near, bad = ratio;
    for (let i=0;i<36;i++) {
      const mid = Math.sqrt(good*bad);
      if (inside(mid)) good = mid;
      else bad = mid;
    }
    return good;
  };
  return {diagonal,start:trim(arc.start),end:trim(arc.end)};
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
