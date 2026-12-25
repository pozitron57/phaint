// Контур штриха переменной толщины.
//
// Вход: точки осевой линии тройками x, y, w (w — полная толщина в точке).
// Выход: набор замкнутых петель из контрольных точек. Петля рисуется сглаженно:
// кривая идёт через середины рёбер (квадратичный B-сплайн), см. view/draw.ts.
//
// Как строится:
//   1. В острых углах (поворот круче 100°) линия рвётся на куски — там получается круглое соединение.
//   2. Внутри куска осевая линия на поворотах уплотняется точками гладкой кривой, проходящей
//      через исходные точки (центростремительный сплайн Катмулла — Рома): контур не зависит от
//      того, как редко перо отдавало отсчёты.
//   3. Для пера огибающая соединяет круглые отпечатки общими касательными.
//      Для фигур и маркера строится лента с заданными торцами и дисками на тесных завитках.
// Все петли одной ориентации, поэтому при заливке nonzero их объединение никогда не даёт дыр.

import { LEGACY_NIB_ASPECT } from './fountain-nib.ts';
import { NIB_MIN_RATIO, PEN_MIN } from './brush.ts';
import type { BBox, Pt } from './geom.ts';

export type Loops = Float32Array[];
/** true — полукруг, false — прямой торец, вектор — нормаль к плоскости среза. */
export type StrokeCap = boolean | Pt;

/** Отрезков в полукруге на конце штриха. */
const CAP_SEGS = 8;
/** B-сплайн проходит чуть внутри многоугольника; множители возвращают радиус на место. */
const CAP_COMP = 1.0195;
const DISC_N = 12;
const DISC_COMP = 1.035;
/** Поворот оси круче этого (100°) считается острым углом. */
const SHARP = (100 * Math.PI) / 180;
/** После уплотнения поворот между соседними точками не больше этого (около 14°). */
const SUB_ANGLE = 0.25;
const MAX_SUB = 8;
const MIN_W = PEN_MIN;

// Направления радиусов одинаковы у всех дисков и круглых торцов.
const discAngles = Array.from({length: DISC_N}, (_, k) => (-2 * Math.PI * k) / DISC_N);
const discX = discAngles.map(Math.cos), discY = discAngles.map(Math.sin);
const capAngles = Array.from({length: CAP_SEGS}, (_, j) => (j * Math.PI) / CAP_SEGS);
const capX = capAngles.map(Math.cos), capY = capAngles.map(Math.sin);

/** Круг радиуса r как петля. Обход в ту же сторону, что и у ленты. */
export function discLoop(cx: number, cy: number, r: number): Float32Array {
  const out = new Float32Array(DISC_N * 2);
  const R = r * DISC_COMP;
  for (let k = 0; k < DISC_N; k++) {
    out[2 * k] = cx + R * discX[k];
    out[2 * k + 1] = cy + R * discY[k];
  }
  return out;
}

/** Прямой стержень: торцы заданы геометрией, а не обрезанием уже округлённой ленты.
 * Повтор точек стыка не даёт квадратичному сглаживанию искривлять длинные боковые стороны. */
export function segmentOutline(pts:Float32Array,roundStart:boolean,roundEnd:boolean):Loops {
  const dx=pts[3]-pts[0],dy=pts[4]-pts[1],len=Math.hypot(dx,dy);
  if(len<1e-9)return strokeOutline(pts);
  const ux=dx/len,uy=dy/len,r=Math.max(pts[2],MIN_W)/2,nx=-uy*r,ny=ux*r;
  const out=new Float32Array(16+2*(CAP_SEGS-1)*(Number(roundStart)+Number(roundEnd)));
  let at=0;
  const corner=(x:number,y:number)=>{out[at++]=x;out[at++]=y;out[at++]=x;out[at++]=y;};
  corner(pts[0]+nx,pts[1]+ny);corner(pts[3]+nx,pts[4]+ny);
  if(roundEnd){cap(out,at,pts[3],pts[4],r,ux,uy);at+=2*(CAP_SEGS-1);}
  corner(pts[3]-nx,pts[4]-ny);corner(pts[0]-nx,pts[1]-ny);
  if(roundStart)cap(out,at,pts[0],pts[1],r,-ux,-uy);
  return [out];
}

export function strokeOutline(pts: ArrayLike<number>, count: number = Math.floor(pts.length / 3),
  startCap:StrokeCap=true, endCap:StrokeCap=true): Loops {
  return outline(pts, count, piece, startCap, endCap);
}

export function penOutline(pts: Float32Array): Loops {
  return outline(pts, pts.length / 3, (loops, d) => brushSweep(loops, d, MIN_W), true, true);
}

/** Учитываем те же разрывы и узлы сплайна, что при заливке, без построения самого контура.
 * Пока чернила укладываются в запас старой рамки, не сдвигаем границы выделения и экспорта. */
export function includeSpline(box:BBox, ox:number, oy:number, pts:Float32Array):void {
  if(pts.length<9)return;
  outline(pts,pts.length/3,(_loops,axis)=>{
    for(let i=3;i<axis.length-3;i+=3){
      const x=axis[i],y=axis[i+1],pad=.6*Math.max(MIN_W,axis[i+2]);
      // Контур округляется до Float32 в локальных координатах, до сдвига на ox, oy.
      box.minX=Math.min(box.minX,ox+Math.fround(x-pad));
      box.minY=Math.min(box.minY,oy+Math.fround(y-pad));
      box.maxX=Math.max(box.maxX,ox+Math.fround(x+pad));
      box.maxY=Math.max(box.maxY,oy+Math.fround(y+pad));
    }
  },true,true);
}

/** В координатах площадки след пера — огибающая кругов. Прямые между
 * последовательными отпечатками сохраняют нанесённые чернила при продлении оси. */
export function fountainOutline(pts: Float32Array, angle: number, aspect = LEGACY_NIB_ASPECT): Loops {
  const c = Math.cos(angle), s = Math.sin(angle), axis: number[] = [];
  for (let i = 0; i < pts.length; i += 3) {
    const x = pts[i], y = pts[i + 1];
    axis.push(c*x + s*y, (c*y - s*x) / aspect, pts[i + 2]);
  }
  const loops: Loops = [];
  // Минимум на шкале относится к широкому ходу. Поперечный может быть тоньше.
  brushSweep(loops, axis, MIN_W * NIB_MIN_RATIO);
  for (const loop of loops) for (let i = 0; i < loop.length; i += 2) {
    const x = loop[i], y = loop[i + 1] * aspect;
    loop[i] = c*x - s*y;
    loop[i + 1] = s*x + c*y;
  }
  return loops;
}

function outline(pts: ArrayLike<number>, n: number, drawPiece: typeof piece, startCap: StrokeCap, endCap: StrokeCap): Loops {
  const loops: Loops = [];
  if (n <= 0) return loops;
  if (n === 1) {
    loops.push(discLoop(pts[0], pts[1], Math.max(pts[2], MIN_W) / 2));
    return loops;
  }

  // Единичные направления отрезков исходной линии.
  const m = n - 1;
  const dir = directions(pts, n);
  if (!dir) {
    // Все точки совпали — это точка.
    let w = MIN_W;
    for (let i = 0; i < n; i++) w = Math.max(w, pts[3 * i + 2]);
    loops.push(discLoop(pts[0], pts[1], w / 2));
    return loops;
  }
  const { dx, dy, len } = dir;

  // Угол поворота в каждой внутренней точке.
  const turn = new Float64Array(n);
  for (let i = 1; i < m; i++) {
    turn[i] = Math.acos(Math.min(1, Math.max(-1, dx[i - 1] * dx[i] + dy[i - 1] * dy[i])));
  }

  let start = 0;
  for (let i = 1; i < m; i++) {
    if (turn[i] > SHARP) {
      drawPiece(loops, densify(pts, start, i, turn, len), start===0 ? startCap : true);
      start = i;
    }
  }
  const d = densify(pts, start, m, turn, len);
  // Без разрывов и добавочных точек у ленты остаются исходные направления.
  const unchanged = start === 0 && d.length === 3 * n;
  drawPiece(loops, d, start===0 ? startCap : true, endCap, unchanged ? dir : undefined);
  return loops;
}

/** Единичные направления отрезков ломаной; нулевые отрезки наследуют соседнее. null — все точки совпали. */
function directions(pts: ArrayLike<number>, n: number): { dx: Float64Array; dy: Float64Array; len: Float64Array } | null {
  const m = n - 1;
  const dx = new Float64Array(m);
  const dy = new Float64Array(m);
  const len = new Float64Array(m);
  let ux = 1;
  let uy = 0;
  let known = false;
  for (let i = 0; i < m; i++) {
    const ax = pts[3 * i + 3] - pts[3 * i];
    const ay = pts[3 * i + 4] - pts[3 * i + 1];
    const l = Math.hypot(ax, ay);
    if (l > 1e-9) {
      ux = ax / l;
      uy = ay / l;
      if (!known) {
        for (let k = 0; k < i; k++) {
          dx[k] = ux;
          dy[k] = uy;
        }
        known = true;
      }
    }
    dx[i] = ux;
    dy[i] = uy;
    len[i] = l;
  }
  return known ? { dx, dy, len } : null;
}

/**
 * Точки куска a..b исходной линии, уплотнённые на поворотах гладкой кривой через исходные точки.
 * Возвращает тройки x, y, w.
 */
function densify(pts: ArrayLike<number>, a: number, b: number, turn: Float64Array, len: Float64Array): number[] {
  const out: number[] = [];
  const px = (i: number): number => (i < a ? 2 * pts[3 * a] - pts[3 * a + 3] : i > b ? 2 * pts[3 * b] - pts[3 * b - 3] : pts[3 * i]);
  const py = (i: number): number => (i < a ? 2 * pts[3 * a + 1] - pts[3 * a + 4] : i > b ? 2 * pts[3 * b + 1] - pts[3 * b - 2] : pts[3 * i + 1]);
  for (let i = a; i < b; i++) {
    const w0 = pts[3 * i + 2];
    const w1 = pts[3 * i + 5];
    out.push(pts[3 * i], pts[3 * i + 1], w0);
    const bend = Math.max(i === a ? 0 : turn[i], i + 1 === b ? 0 : turn[i + 1]);
    const steps = Math.min(MAX_SUB, 1 + Math.floor(bend / SUB_ANGLE));
    if (steps < 2) continue;

    // Центростремительный сплайн Катмулла — Рома по точкам i-1, i, i+1, i+2 (на краях куска — отражение).
    const x0 = px(i - 1);
    const y0 = py(i - 1);
    const x1 = pts[3 * i];
    const y1 = pts[3 * i + 1];
    const x2 = pts[3 * i + 3];
    const y2 = pts[3 * i + 4];
    const x3 = px(i + 2);
    const y3 = py(i + 2);
    // Только для отражённых точек на краях ещё нет рассчитанной длины.
    const k01 = Math.max(1e-4, Math.sqrt(i === a ? Math.hypot(x1 - x0, y1 - y0) : len[i - 1]));
    const k12 = Math.max(1e-4, Math.sqrt(len[i]));
    const k23 = Math.max(1e-4, Math.sqrt(i + 1 === b ? Math.hypot(x3 - x2, y3 - y2) : len[i + 1]));
    const t1 = k01;
    const t2 = t1 + k12;
    const t3 = t2 + k23;
    for (let s = 1; s < steps; s++) {
      const u = s / steps;
      const t = t1 + u * k12;
      const a1 = (t1 - t) / t1;
      const b1 = t / t1;
      const a2 = (t2 - t) / k12;
      const b2 = (t - t1) / k12;
      const a3 = (t3 - t) / k23;
      const b3 = (t - t2) / k23;
      const A1x = a1 * x0 + b1 * x1;
      const A1y = a1 * y0 + b1 * y1;
      const A2x = a2 * x1 + b2 * x2;
      const A2y = a2 * y1 + b2 * y2;
      const A3x = a3 * x2 + b3 * x3;
      const A3y = a3 * y2 + b3 * y3;
      const c1 = (t2 - t) / t2;
      const d1 = t / t2;
      const c2 = (t3 - t) / (t3 - t1);
      const d2 = (t - t1) / (t3 - t1);
      const B1x = c1 * A1x + d1 * A2x;
      const B1y = c1 * A1y + d1 * A2y;
      const B2x = c2 * A2x + d2 * A3x;
      const B2y = c2 * A2y + d2 * A3y;
      out.push(a2 * B1x + b2 * B2x, a2 * B1y + b2 * B2y, w0 + (w1 - w0) * u);
    }
  }
  out.push(pts[3 * b], pts[3 * b + 1], pts[3 * b + 2]);
  return out;
}

/** Дуга между точками касания. Контрольные точки лежат на пересечениях касательных:
 * квадратичный сплайн касается окружности в серединах соседних рёбер. */
function brushArc(out: number[], x: number, y: number, r: number, angle: number, sweep: number, span: number): void {
  if (sweep === 0) {
    out.push(x + r * Math.cos(angle), y + r * Math.sin(angle));
    return;
  }
  const steps = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 12)));
  const step = sweep / steps;
  const radius = r / Math.cos(step / 2);
  // На коротком плавном стыке хватает одной контрольной точки. На длинной
  // касательной сплайн может скруглить слишком далеко от отпечатка: фиксируем оба касания.
  const anchors = steps > 1 || span * Math.abs(sweep) / 4 > Math.min(0.1, r * 0.04);
  if (anchors) out.push(x + r * Math.cos(angle), y + r * Math.sin(angle));
  for (let j = 0; j < steps; j++) {
    const a = angle + (j + 0.5) * step;
    out.push(x + radius * Math.cos(a), y + radius * Math.sin(a));
  }
  if (anchors) out.push(x + r * Math.cos(angle + sweep), y + r * Math.sin(angle + sweep));
}

/** След круглой кисти с линейным изменением радиуса между соседними отсчётами.
 * Нормаль к общей касательной составляет с осью угол acos((r0-r1)/расстояние).
 * Если один диск целиком внутри другого, весь переход уже покрыт большим диском. */
function brushSweep(loops: Loops, d: number[], minWidth: number): void {
  const last = d.length / 3 - 1;
  const radius = (i: number) => Math.max(minWidth, d[3 * i + 2]) / 2;
  const heading: number[] = [], spread: number[] = [], lengths: number[] = [];
  let first = 0;
  for (let i = 0; i <= last; i++) {
    const r = radius(i);
    if (i < last) {
      const dx = d[3*i+3] - d[3*i], dy = d[3*i+4] - d[3*i+1];
      const length = Math.hypot(dx, dy), dr = radius(i + 1) - r;
      if (Math.abs(dr) < length) {
        heading[i] = Math.atan2(dy, dx);
        spread[i] = Math.acos(-dr / length);
        lengths[i] = length;
        continue;
      }
    }
    if (first === i) {
      // Одиночный отпечаток между разрывами нужен, только если его не покрыл сосед.
      if ((i === 0 || radius(i - 1) < r) && (i === last || radius(i + 1) <= r)) {
        loops.push(discLoop(d[3*i], d[3*i+1], r));
      }
    } else {
      const edge: number[] = [];
      const arc = (at: number, a: number, sweep: number, span = Infinity) =>
        brushArc(edge, d[3*at], d[3*at+1], radius(at), a, sweep, span);
      const side = (at: number, left: boolean) => {
        let turn = heading[at] - heading[at - 1];
        if (turn > Math.PI) turn -= 2 * Math.PI;
        if (turn < -Math.PI) turn += 2 * Math.PI;
        const change = spread[at] - spread[at - 1];
        const span = Math.max(lengths[at - 1], lengths[at]);
        if (left) {
          // На тесном изгибе оси или при резкой смене нажима огибающая складывается
          // внутрь отпечатка. Заполняем его, чтобы сглаживание складок не оставляло просветов.
          const r = radius(at);
          if (r * (Math.abs(turn) + Math.abs(change)) > Math.min(lengths[at - 1], lengths[at])) {
            loops.push(discLoop(d[3*at], d[3*at+1], r));
          }
          arc(at, heading[at - 1] + spread[at - 1], turn + change, span);
        } else {
          arc(at, heading[at] - spread[at], change - turn, span);
        }
      };
      arc(first, heading[first] - spread[first], 2 * (spread[first] - Math.PI));
      for (let j = first + 1; j < i; j++) side(j, true);
      arc(i, heading[i - 1] + spread[i - 1], -2 * spread[i - 1]);
      for (let j = i - 1; j > first; j--) side(j, false);
      loops.push(Float32Array.from(edge));
    }
    first = i + 1;
  }
}

/** Пересечение обеих сторон ленты с основанием головки. На развороте линии
 * ограничиваем косой срез двумя радиусами, дальше используем обычный круглый конец. */
function cutNormal(cap:StrokeCap,tx:number,ty:number):Pt|undefined {
  if(typeof cap!=='object')return;
  const along=tx*cap.x+ty*cap.y;
  if(!along||Math.abs(along)<.5*Math.hypot(cap.x,cap.y))return;
  return {x:-cap.y/along,y:cap.x/along};
}

/** Лента и, если нужно, диски для одного куска линии (тройки x, y, w; не меньше двух точек). */
function piece(loops: Loops, d: number[], start:StrokeCap=true, end:StrokeCap=true, dir = directions(d, d.length / 3)): void {
  const cnt = d.length / 3;
  if (!dir) {
    loops.push(discLoop(d[0], d[1], Math.max(d[2], MIN_W) / 2));
    return;
  }
  const { dx, dy, len } = dir;
  const last = cnt - 1;
  const firstCut=cutNormal(start,dx[0],dy[0]), lastCut=cutNormal(end,dx[last-1],dy[last-1]);
  const roundStart=start!==false&&!firstCut, roundEnd=end!==false&&!lastCut;
  const startCap=roundStart?CAP_SEGS-1:2,endCap=roundEnd?CAP_SEGS-1:2;
  const out = new Float32Array((2 * cnt + startCap + endCap) * 2);
  const rightBase = cnt + endCap;

  for (let i = 0; i <= last; i++) {
    let tx: number;
    let ty: number;
    if (i === 0) {
      tx = dx[0];
      ty = dy[0];
    } else if (i === last) {
      tx = dx[last - 1];
      ty = dy[last - 1];
    } else {
      // Нормаль к биссектрисе соседних отрезков.
      tx = dx[i - 1] + dx[i];
      ty = dy[i - 1] + dy[i];
      const tl = Math.hypot(tx, ty);
      if (tl > 1e-6) {
        tx /= tl;
        ty /= tl;
      } else {
        tx = dx[i];
        ty = dy[i];
      }
      // Радиус изгиба меньше ~0.6 толщины: внутренняя сторона ленты выворачивается
      // и может дать дыру — закрываем диском.
      const theta = Math.acos(Math.min(1, Math.max(-1, dx[i - 1] * dx[i] + dy[i - 1] * dy[i])));
      const w = d[3 * i + 2];
      if (theta > 1e-3 && (len[i - 1] + len[i]) / 2 < theta * 0.6 * w) {
        loops.push(discLoop(d[3 * i], d[3 * i + 1], Math.max(w, MIN_W) / 2));
      }
    }
    const h = Math.max(d[3 * i + 2], MIN_W) / 2;
    const cut=i===0?firstCut:i===last?lastCut:undefined;
    const nx = (cut ? cut.x : -ty) * h;
    const ny = (cut ? cut.y : tx) * h;
    const x = d[3 * i];
    const y = d[3 * i + 1];
    out[2 * i] = x + nx;
    out[2 * i + 1] = y + ny;
    const ri = (rightBase + (last - i)) * 2;
    out[ri] = x - nx;
    out[ri + 1] = y - ny;
  }

  // Полукруг на конце: от левой стороны через направление движения к правой.
  if(roundEnd)cap(out, cnt * 2, d[3 * last], d[3 * last + 1], Math.max(d[3 * last + 2], MIN_W) / 2, dx[last - 1], dy[last - 1]);
  else out.set([out[2*last],out[2*last+1],out[2*rightBase],out[2*rightBase+1]],cnt*2);
  // Полукруг в начале: от правой стороны через «назад» к левой.
  const tail=(2*cnt+endCap)*2;
  if(roundStart)cap(out,tail,d[0],d[1],Math.max(d[2],MIN_W)/2,-dx[0],-dy[0]);
  else out.set([out[tail-2],out[tail-1],out[0],out[1]],tail);
  loops.push(out);
}

/** Пишет внутренние точки полукруга вокруг (cx, cy), выпуклого в направлении (fx, fy). */
function cap(out: Float32Array, at: number, cx: number, cy: number, r: number, fx: number, fy: number): void {
  const R = r * CAP_COMP;
  // Нормаль «слева» от направления: (-fy, fx).
  for (let j = 1; j < CAP_SEGS; j++) {
    const c = capX[j], s = capY[j];
    out[at++] = cx + (-fy * c + fx * s) * R;
    out[at++] = cy + (fx * c + fy * s) * R;
  }
}

/** Ориентированная площадь петли (для тестов): у всех петель знак должен совпадать. */
export function loopArea(p: ArrayLike<number>): number {
  const n = p.length >> 1;
  let s = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    s += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1];
  }
  return s / 2;
}
