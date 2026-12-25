// Частичный векторный ластик: пересечения осевой линии с непрерывным следом круглого ластика.
// Возвращает оставшиеся куски с исходными нажимом и цветом. Учитывает толщину линии,
// разреженные отсчёты и касания-точки; быстрый проход не оставляет промежутков между событиями.
import type { Pt } from './geom.ts';
import type { StrokeObj } from './types.ts';
import { LEGACY_NIB_ASPECT } from './fountain-nib.ts';

type Interval = [number, number];
const EPS = 1e-9;

// Касательные к эллипсу, заданные нормалями в системе пера. Погрешность
// внешней огибающей меньше 0,00008 × (радиус ластика + большая полуось / отношение осей).
const nibNormals = Array.from({length: 256}, (_, i) => {
  const angle = 2 * Math.PI * i / 256, x = Math.cos(angle), y = Math.sin(angle);
  return {x, y};
});

/** У каждой касательной сумма опорных расстояний капсулы и отпечатка линейна
 * по ширине. Пересечение ограничений сразу даёт непрерывный интервал вдоль оси. */
function nibSweep(angle: number, aspect: number, ax: number, ay: number, bx: number, by: number, radius: number) {
  const c = Math.cos(angle), s = Math.sin(angle);
  // Отсчёт от начала ластика сохраняет точность на длинном штрихе.
  const ux = bx - ax, uy = by - ay, length = Math.hypot(ux, uy);
  const plane = (nx: number, ny: number, spread: number) =>
    ({nx, ny, spread, offset: radius + Math.max(0, nx * ux + ny * uy)});
  const planes = nibNormals.map(({x, y}) => plane(c*x - s*y, s*x + c*y, Math.hypot(x, aspect*y)/2));
  if (length) {
    // У боковин следа свои точные нормали, в том числе при длинном косом проходе.
    const nx = -uy / length, ny = ux / length;
    const spread = Math.hypot(c*nx + s*ny, aspect * (c*ny - s*nx)) / 2;
    planes.push(plane(nx, ny, spread), plane(-nx, -ny, spread));
  }
  return (x: number, y: number, dx: number, dy: number, w: number, dw: number): Interval[] => {
    let lo = 0, hi = 1;
    for (const {nx, ny, spread, offset} of planes) {
      const start = nx*(x-ax) + ny*(y-ay) - w*spread - offset;
      const delta = nx*dx + ny*dy - dw*spread;
      if (start > EPS) {
        if (start + delta > EPS) return [];
        lo = Math.max(lo, -start / delta);
      } else if (start + delta > EPS) {
        hi = Math.min(hi, -start / delta);
      }
      if (hi < lo) return [];
    }
    return [[lo, hi]];
  };
}

function distance2(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx-ax, dy = by-ay, len = dx*dx+dy*dy;
  const t = len ? Math.max(0, Math.min(1, ((x-ax)*dx+(y-ay)*dy)/len)) : 0;
  return (x-ax-t*dx)**2 + (y-ay-t*dy)**2;
}

/** Части отрезка внутри капсулы. Радиус расширен на линейно меняющуюся полутолщину штриха. */
function cuts(x: number, y: number, dx: number, dy: number, w: number, dw: number,
  ax: number, ay: number, bx: number, by: number, radius: number): Interval[] {
  const pad = radius + Math.max(w, w+dw)/2;
  if (Math.max(x,x+dx)+pad < Math.min(ax,bx) || Math.min(x,x+dx)-pad > Math.max(ax,bx)
    || Math.max(y,y+dy)+pad < Math.min(ay,by) || Math.min(y,y+dy)-pad > Math.max(ay,by)) return [];
  const ux=bx-ax, uy=by-ay, length2=ux*ux+uy*uy;
  const qx=x-ax, qy=y-ay;
  const s0=length2 ? (qx*ux+qy*uy)/length2 : 0;
  const sd=length2 ? (dx*ux+dy*uy)/length2 : 0;
  const spans=[0,1];
  if (Math.abs(sd)>EPS) for (const s of [0,1]) {
    const t=(s-s0)/sd;
    if (t>0 && t<1) spans.push(t);
  }
  spans.sort((a,b)=>a-b);
  const out: Interval[]=[];
  for (let i=1;i<spans.length;i++) {
    const lo=spans[i-1], hi=spans[i], s=s0+sd*(lo+hi)/2;
    let ex=qx, ey=qy, vx=dx, vy=dy;
    if (s>=1) { ex-=ux; ey-=uy; }
    else if (s>0) { ex-=ux*s0; ey-=uy*s0; vx-=ux*sd; vy-=uy*sd; }
    const r=radius+w/2, dr=dw/2;
    const a=vx*vx+vy*vy-dr*dr, b=2*(ex*vx+ey*vy-r*dr), c=ex*ex+ey*ey-r*r;
    const points=[lo,hi];
    const root=(t: number): void => { if (t>lo && t<hi) points.push(t); };
    if (Math.abs(a)<EPS) { if (Math.abs(b)>EPS) root(-c/b); }
    else {
      const disc=b*b-4*a*c;
      if (disc>=0) {
        // Устойчивая форма корней, в том числе для очень короткого конца длинного штриха.
        const q=-0.5*(b+(b<0 ? -1 : 1)*Math.sqrt(disc));
        root(q/a); if (q) root(c/q);
      }
    }
    points.sort((a,b)=>a-b);
    for (let j=1;j<points.length;j++) {
      const start=points[j-1], end=points[j], t=(start+end)/2;
      if (end-start<=EPS || (a*t+b)*t+c>0) continue;
      const last=out.at(-1);
      if (last && start-last[1]<EPS) last[1]=end;
      else out.push([start,end]);
    }
  }
  return out;
}

/** null — ластик не задел штрих; [] — стёр целиком; иначе оставшиеся фрагменты. */
export function eraseStroke(stroke: StrokeObj, from: Pt, to: Pt, radius: number): Float32Array[] | null {
  const p=stroke.pts;
  const ax=from.x-stroke.ox, ay=from.y-stroke.oy, bx=to.x-stroke.ox, by=to.y-stroke.oy;
  const angle = stroke.nibAngle, aspect = stroke.nibAspect ?? LEGACY_NIB_ASPECT;
  if (p.length===3) {
    if (angle !== undefined) return nibSweep(angle,aspect,ax,ay,bx,by,radius)(p[0],p[1],0,0,p[2],0).length ? [] : null;
    return distance2(p[0],p[1],ax,ay,bx,by)<=(radius+p[2]/2)**2 ? [] : null;
  }
  let nib: ReturnType<typeof nibSweep> | undefined;
  const pieces: Float32Array[]=[];
  let part: number[]=[], changed=false;
  const flush=(): void => { if (part.length) pieces.push(Float32Array.from(part)); part=[]; };
  const append=(px:number,py:number,pw:number): void => {
    const n=part.length;
    if (n && Math.abs(part[n-3]-px)<EPS && Math.abs(part[n-2]-py)<EPS && Math.abs(part[n-1]-pw)<EPS) return;
    part.push(px,py,pw);
  };
  for (let i=3;i<p.length;i+=3) {
    const x=p[i-3], y=p[i-2], w=p[i-1], dx=p[i]-x, dy=p[i+1]-y, dw=p[i+2]-w;
    let removed=cuts(x,y,dx,dy,w,dw,ax,ay,bx,by,radius);
    // При промахе по охватывающему кругу не строим 256 касательных к перу.
    if (angle !== undefined && removed.length) {
      nib ??= nibSweep(angle,aspect,ax,ay,bx,by,radius);
      removed=nib(x,y,dx,dy,w,dw);
    }
    // Рамка длинной кривой часто задевает ластик лишь пустым местом.
    // Копируем целую часть оси только после первого настоящего разреза.
    if (!changed) {
      if (!removed.length) continue;
      if (i>3) for (let j=0;j<i;j+=3) append(p[j],p[j+1],p[j+2]);
      changed=true;
    }
    const at=(t:number):void=>append(x+dx*t,y+dy*t,w+dw*t);
    let start=0;
    for (const [lo,hi] of removed) {
      if (lo-start>EPS) { at(start); at(lo); }
      flush(); start=hi;
    }
    if (1-start>EPS) { at(start); at(1); }
  }
  if (!changed) return null;
  flush();
  return pieces;
}
