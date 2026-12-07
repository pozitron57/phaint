// Изотермы и адиабаты на общих осях. Подсказки и привязки не добавляют объектов в документ.
import type { App } from '../app.ts';
import { matApply, matInvert, matMul, type Mat, type Pt } from '../core/geom.ts';
import { nearestPvRatio, pvAxes, pvAxisHeight, pvIntersection, pvNearDiagonal, pvPoint, pvPoints, pvQuadrant, pvThrough, type PvArc, type PvAxes } from '../core/pv.ts';
import { identity } from '../core/shapes.ts';
import { gridSnap, snapPoint } from '../core/snap.ts';
import type { Obj, StrokeObj } from '../core/types.ts';

const SNAP_PX = 9;

/** На захвате жёлтой ручки ищем оси в том же нуле с теми же направлениями.
 * Работает и после чтения SVG. Перенос или удаление осей не меняет саму кривую. */
export function pvScaleAxes(app: App, curve: Obj | null): PvAxes | undefined {
  if (curve?.kind !== 'stroke' || !curve.shape?.pv) return;
  const m = curve.shape.frame, x = curve.ox+m.e, y = curve.oy+m.f;
  const eps = 1e-5;
  let best: PvAxes | undefined, z = -Infinity;
  for (const o of app.doc.query({minX:x-eps,minY:y-eps,maxX:x+eps,maxY:y+eps})) {
    const axes = pvAxes(o);
    if (!axes) continue;
    const f = axes.frame;
    if (Math.hypot(f.e-x,f.f-y)>eps || Math.abs(f.a*m.b-f.b*m.a)>1e-7*Math.hypot(m.a,m.b) ||
        Math.abs(f.c*m.d-f.d*m.c)>1e-7*Math.hypot(m.c,m.d)) continue;
    if (o.id === app.curveAxesId) return axes;
    if (o.z > z) { best = axes; z = o.z; }
  }
  return best;
}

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
function nearbyStart(app: App, frame: Mat, raw: Pt, gamma: number): Pt | undefined {
  let best = SNAP_PX / app.view.scale;
  let endpoint: Pt | undefined, point: Pt | undefined, endDistance = best;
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
    if (distance < best) { best = distance; point = q; }
  }
  return endpoint??point;
}

/** Кривую ищем в четверти пера. Если прилипли к сетке, четверть задаёт сам узел. */
export function pvStart(app: App, axes: PvAxes, world: Pt, gamma: number, alt: boolean) {
  const inv = matInvert(axes.frame);
  const raw = matApply(inv,world.x,world.y);
  let frame = pvQuadrant(axes.frame,raw);
  let point = alt ? undefined : nearbyStart(app,frame,{x:Math.abs(raw.x),y:Math.abs(raw.y)},gamma);
  if (!point) {
    const {snapToGrid,grid} = app.settings;
    const anchor = gridSnap(snapToGrid,alt) ? snapPoint(world,grid.step) : world;
    const local = matApply(inv,anchor.x,anchor.y);
    frame = pvQuadrant(axes.frame,local);
    point = {x:Math.abs(local.x),y:Math.abs(local.y)};
  }
  const pv = pvThrough(point,gamma);
  if (pv) return {pv,frame:{...frame,e:0,f:0}};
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

export function drawPvGuide(ctx: CanvasRenderingContext2D, app: App, axes: PvAxes, branch: {frame: Mat; pv?: PvArc} | undefined,
    gamma: number, snapped: boolean): void {
  const {frame,width,height,negativeWidth,negativeHeight} = axes, px = 1/app.view.scale;
  ctx.save();
  app.renderer.place(ctx,frame.e,frame.f);
  ctx.save();
  ctx.transform(frame.a,frame.b,frame.c,frame.d,0,0);
  ctx.lineWidth = 6*px;
  ctx.strokeStyle = 'rgba(49,110,210,.22)';
  ctx.beginPath();
  ctx.moveTo(-negativeWidth,0); ctx.lineTo(width,0);
  ctx.moveTo(0,-negativeHeight); ctx.lineTo(0,height);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = '#315ca8'; ctx.lineWidth = 1.5*px;
  ctx.beginPath(); ctx.arc(0,0,5*px,0,2*Math.PI); ctx.stroke();
  if (branch?.pv) {
    const {frame:m,pv:arc} = branch;
    ctx.transform(m.a,m.b,m.c,m.d,0,0);
    const {diagonal} = arc;
    // У осей без продолжения сохраняем прежний размах подсказки в любой четверти.
    const reachX = negativeWidth && m.a*frame.a+m.b*frame.b<0 ? negativeWidth : width;
    const reachY = pvAxisHeight(axes,m);
    const start = Math.min(arc.start,arc.end,(diagonal/reachY)**(1/gamma));
    const end = Math.max(arc.start,arc.end,reachX/diagonal);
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

/** Биссектриса от нуля и, если нужно, продолжение дуги до жёлтой ручки. */
export function drawPvControls(ctx: CanvasRenderingContext2D, app: App, o: StrokeObj): void {
  const {frame,pv,gamma} = o.shape!;
  if (!pv) return;
  const {diagonal} = pv, px = 1/app.view.scale;
  const nearest = pvNearDiagonal(pv);
  ctx.save();
  app.renderer.place(ctx,o.ox,o.oy);
  ctx.strokeStyle = '#315ca8'; ctx.lineWidth = px; ctx.setLineDash([4*px,4*px]);
  if (nearest !== 1) trace(ctx,{diagonal,start:nearest,end:1},gamma??1,frame);
  const handle = matApply(frame,diagonal,diagonal);
  ctx.beginPath(); ctx.moveTo(frame.e,frame.f); ctx.lineTo(handle.x,handle.y); ctx.stroke();
  ctx.restore();
}
