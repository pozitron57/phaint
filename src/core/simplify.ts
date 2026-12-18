// Упрощение штриха: алгоритм Рамера — Дугласа — Пекера по тройкам x, y, w.
// Толщина участвует в расстоянии наравне с координатами, поэтому перепады нажатия сохраняются.

/** Возвращает новые тройки; tol — допустимое отклонение в единицах холста. */
export function simplify(pts: ArrayLike<number>, tol: number): Float32Array {
  const n = Math.floor(pts.length / 3);
  // Полностью совпадающие центры описывают один диск. Между разными центрами
  // сохраняем и приход, и уход с их нажимом, даже когда перо постояло между ними.
  if (n > 1) {
    let i = 1, w = pts[2];
    while (i < n && pts[3*i] === pts[0] && pts[3*i+1] === pts[1]) {
      w = Math.max(w, pts[3*i+2]);
      i++;
    }
    if (i === n) return Float32Array.of(pts[0], pts[1], w);
  }
  if (n <= 2 || !(tol > 0)) return Float32Array.from(pts as ArrayLike<number>);
  const keep = markPoints(pts, 0, tol);
  let m = 0;
  for (let i = 0; i < n; i++) m += keep[i];
  const out = new Float32Array(m * 3);
  copyPoints(pts, out, 0, keep);
  return out;
}

/** Убираем только промежуточные точки последнего шага. first — номер
 * тройки в начале шага. Сохранённые координаты и ширина не меняются. */
export function simplifyTail(pts: number[], first: number, tol: number): void {
  if (pts.length <= 3 * (first + 2) || !(tol > 0)) return;
  pts.length = copyPoints(pts, pts, first, markPoints(pts, first, tol));
}

function copyPoints(pts: ArrayLike<number>, out: number[] | Float32Array, first: number, keep: Uint8Array): number {
  let o = 3 * first;
  for (let i = 0; i < keep.length; i++) {
    if (!keep[i]) continue;
    const p = 3 * (first + i);
    out[o++] = pts[p];
    out[o++] = pts[p + 1];
    out[o++] = pts[p + 2];
  }
  return o;
}

function markPoints(pts: ArrayLike<number>, first: number, tol: number): Uint8Array {
  const n = Math.floor(pts.length / 3) - first;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const tol2 = tol * tol;
  const stack: number[] = [first, first + n - 1];
  while (stack.length) {
    const b = stack.pop() as number;
    const a = stack.pop() as number;
    if (b - a < 2) continue;
    const ax = pts[3 * a];
    const ay = pts[3 * a + 1];
    const aw = pts[3 * a + 2];
    const ux = pts[3 * b] - ax;
    const uy = pts[3 * b + 1] - ay;
    const uw = pts[3 * b + 2] - aw;
    const uu = ux * ux + uy * uy + uw * uw;
    let worst = -1;
    let worstD = tol2;
    for (let i = a + 1; i < b; i++) {
      const px = pts[3 * i] - ax;
      const py = pts[3 * i + 1] - ay;
      const pw = pts[3 * i + 2] - aw;
      let t = uu > 0 ? (px * ux + py * uy + pw * uw) / uu : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = px - t * ux;
      const ey = py - t * uy;
      const ew = pw - t * uw;
      const d = ex * ex + ey * ey + ew * ew;
      if (d > worstD) {
        worstD = d;
        worst = i;
      }
    }
    if (worst >= 0) {
      // На частой дрожи максимум может каждый раз приходиться на первый отсчёт.
      // Ограничиваем глубину разбиения длинного штриха при подготовке живого кадра.
      if (b - a > 128 && Math.min(worst - a, b - worst) < (b - a) / 4) worst = Math.floor((a + b) / 2);
      keep[worst - first] = 1;
      stack.push(a, worst, worst, b);
    }
  }
  return keep;
}
