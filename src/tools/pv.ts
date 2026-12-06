// Изотермы и адиабаты на общих осях. Подсказки и привязки не добавляют объектов в документ.
import type { App } from '../app.ts';
import { matApply, matInvert, matMul, type Mat, type Pt } from '../core/geom.ts';
import { nearestPvRatio, pvIntersection, pvPoint, pvPoints, pvThrough, type PvArc, type PvAxes } from '../core/pv.ts';
import { identity } from '../core/shapes.ts';
import { gridSnap, snapPoint } from '../core/snap.ts';
import type { StrokeObj } from '../core/types.ts';

const SNAP_PX = 9;

/** Кривые с тем же нулём и направлениями осей, в координатах текущей фигуры.
 * После совместного растяжения осей и кривых единицы длины могут различаться. */
function* nearbyCurves(app: App, frame: Mat, p: Pt, gamma: number) {
  const radius = SNAP_PX / app.view.scale;
  const {x,y} = matApply(frame,p.x,p.y);
  const inverse = matInvert(frame);
  for (const o of app.doc.query({minX:x-radius,minY:y-radius,maxX:x+radius,maxY:y+radius})) {
    if (o.kind !== 'stroke' || !o.shape?.pv || o.clip || o.erasures?.length) continue;
    const g = o.shape.gamma ?? 1;
    if (g === gamma) continue;
    const m = o.shape.frame;
    const relative = matMul(inverse,{...m,e:o.ox+m.e,f:o.oy+m.f});
    if (Math.abs(relative.e)+Math.abs(relative.f) > 1e-5 || relative.a <= 0 || relative.d <= 0 ||
        Math.abs(relative.b) > relative.a*1e-7 || Math.abs(relative.c) > relative.d*1e-7) continue;
    const {diagonal,start,end} = o.shape.pv;
    const d = diagonal * (relative.a**g * relative.d)**(1/(g+1));
    const scale = diagonal * relative.a;
    yield {gamma:g, diagonal:d, minX:scale*Math.min(start,end), maxX:scale*Math.max(start,end)};
  }
}

/** На уже проведённой кривой можно начать следующий процесс точно между узлами. */
export function pvStart(app: App, axes: PvAxes, world: Pt, gamma: number, alt: boolean): PvArc | undefined {
  const {frame} = axes, inv = matInvert(frame);
  const raw = matApply(inv,world.x,world.y);
  const {snapToGrid,grid} = app.settings;
  const anchor = gridSnap(snapToGrid,alt) ? snapPoint(world,grid.step) : world;
  let local = matApply(inv,anchor.x,anchor.y);
  let best = SNAP_PX / app.view.scale;
  let endpoint: Pt | undefined, endDistance = best;
  if (!alt) {
    for (const c of nearbyCurves(app,frame,raw,gamma)) {
      // Вблизи конца начинаем в самом состоянии газа, чтобы не оставлять короткий хвост.
      for (const x of [c.minX,c.maxX]) {
        const q = pvPoint(c.diagonal,c.gamma,x/c.diagonal);
        const distance = Math.hypot(q.x-raw.x,q.y-raw.y);
        if (distance < endDistance) { endDistance = distance; endpoint = q; }
      }
      if (endpoint) continue;
      const ratio = nearestPvRatio(raw,c.diagonal,c.gamma,frame);
      const x = Math.max(c.minX,Math.min(c.maxX,c.diagonal*ratio));
      const q = pvPoint(c.diagonal,c.gamma,x/c.diagonal);
      const distance = Math.hypot(q.x-raw.x,q.y-raw.y);
      if (distance < best) { best = distance; local = q; }
    }
  }
  return pvThrough(endpoint??local,gamma);
}

/** В пределах допуска конец попадает в математическое пересечение с видимой частью соседней дуги. */
export function pvEnd(app: App, frame: Mat, arc: PvArc, gamma: number, local: Pt, alt: boolean) {
  let ratio = nearestPvRatio(local,arc.diagonal,gamma,frame);
  const p = pvPoint(arc.diagonal,gamma,ratio);
  let best = SNAP_PX / app.view.scale, snapped = false;
  if (!alt) {
    for (const c of nearbyCurves(app,frame,p,gamma)) {
      const x = pvIntersection(arc.diagonal,gamma,c.diagonal,c.gamma);
      if (x === undefined || x < c.minX-1e-6 || x > c.maxX+1e-6) continue;
      const q = pvPoint(arc.diagonal,gamma,x/arc.diagonal);
      const dx = q.x-p.x, dy = q.y-p.y;
      const distance = Math.hypot(frame.a*dx+frame.c*dy,frame.b*dx+frame.d*dy);
      if (distance < best) { best = distance; ratio = x/arc.diagonal; snapped = true; }
    }
  }
  return {ratio,snapped};
}

function trace(ctx: CanvasRenderingContext2D, arc: PvArc, gamma: number, frame: Mat): void {
  const pts = pvPoints(arc,gamma,frame,1);
  ctx.beginPath();
  for (let i=0; i<pts.length; i+=3) ctx.lineTo(pts[i],pts[i+1]);
  ctx.stroke();
}

export function drawPvGuide(ctx: CanvasRenderingContext2D, app: App, axes: PvAxes, arc: PvArc | undefined,
    gamma: number, snapped: boolean): void {
  const {frame,width,height} = axes, px = 1/app.view.scale;
  ctx.save();
  app.renderer.place(ctx,frame.e,frame.f);
  ctx.transform(frame.a,frame.b,frame.c,frame.d,0,0);
  ctx.lineWidth = 6*px;
  ctx.strokeStyle = 'rgba(49,110,210,.22)';
  ctx.beginPath(); ctx.moveTo(width,0); ctx.lineTo(0,0); ctx.lineTo(0,height); ctx.stroke();
  ctx.strokeStyle = '#315ca8'; ctx.lineWidth = 1.5*px;
  ctx.beginPath(); ctx.arc(0,0,5*px,0,2*Math.PI); ctx.stroke();
  if (arc) {
    const {diagonal} = arc;
    const start = Math.min(arc.start,arc.end,(diagonal/height)**(1/gamma));
    const end = Math.max(arc.start,arc.end,width/diagonal);
    ctx.save();
    ctx.strokeStyle = app.ink.color; ctx.globalAlpha = .28;
    ctx.lineWidth = Math.max(1.5*px,Math.min(app.ink.width,4*px));
    trace(ctx,{diagonal,start,end},gamma,identity());
    ctx.restore();
    const p = pvPoint(diagonal,gamma,arc.end);
    ctx.beginPath(); ctx.arc(p.x,p.y,(snapped ? 6 : 4)*px,0,2*Math.PI);
    ctx.fillStyle = snapped ? '#ffd15c' : 'white'; ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

/** За пределами выбранного участка показываем продолжение до ручки на биссектрисе. */
export function drawPvControls(ctx: CanvasRenderingContext2D, app: App, o: StrokeObj): void {
  const {frame,pv,gamma} = o.shape!;
  if (!pv) return;
  const {diagonal,start,end} = pv, px = 1/app.view.scale;
  const nearest = Math.max(Math.min(start,end), Math.min(1,Math.max(start,end)));
  ctx.save();
  app.renderer.place(ctx,o.ox,o.oy);
  ctx.strokeStyle = '#315ca8'; ctx.lineWidth = px; ctx.setLineDash([4*px,4*px]);
  if (nearest !== 1) trace(ctx,{diagonal,start:nearest,end:1},gamma??1,frame);
  const delta = 22*px / Math.hypot(frame.a+frame.c,frame.b+frame.d);
  const a = matApply(frame,diagonal-delta,diagonal-delta), b = matApply(frame,diagonal+delta,diagonal+delta);
  ctx.beginPath(); ctx.moveTo(a.x,a.y); ctx.lineTo(b.x,b.y); ctx.stroke();
  ctx.restore();
}
