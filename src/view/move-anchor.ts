// Опора для переноса в X выбирается по первому касанию. У внешнего SVG опора включается модификатором.
import { boxPolygon, insideClip } from '../core/clip.ts';
import { ellipseExtrema, matApply, matInvert, matMul, type Pt } from '../core/geom.ts';
import { objectMatrix } from '../core/transform.ts';
import type { Obj } from '../core/types.ts';

function anchors(o: Obj): Pt[] {
  let points: Pt[] = [];
  const m = objectMatrix(o);
  if (o.kind === 'stroke') {
    if (o.shape?.kind === 'ellipse') {
      const frame=matMul(m,o.shape.frame);
      points = [{x:frame.e,y:frame.f},...ellipseExtrema(frame,o.shape.length,o.shape.height)];
    } else if (o.shape?.kind === 'rectangle') {
      const {frame,length,height}=o.shape, world=matMul(m,frame);
      for(const x of [0,length])for(const y of [0,height])points.push(matApply(world,x,y));
    } else if (o.pts.length >= 3) {
      const point = (i: number) => matApply(m,o.pts[i],o.pts[i+1]);
      points.push(point(0));
      if (o.shape?.kind === 'coordinates') {
        for (let i=3;i<o.pts.length;i+=3) points.push(point(i));
      } else if (o.pts.length > 3) points.push(point(o.pts.length-3));
    }
  }
  if (o.clip && points.length) {
    const inverse = matInvert(m), clip = o.clip;
    points = points.filter(p => insideClip(clip,matApply(inverse,p.x,p.y)));
  }
  return points.length ? points : boxPolygon(o.bbox);
}

export function selectionMoveAnchor(objects: readonly Obj[], grab: Pt, externalSvg=false): Pt | null {
  let best: Pt | null = null, distance = Infinity;
  for (const o of objects) {
    const external=o.kind==='vector'&&!o.native||o.kind==='svg'&&!o.pdfPage;
    if (external!==externalSvg || o.kind==='stroke'&&!o.shape || o.kind==='vector'&&o.native) continue;
    const b = o.bbox;
    const dx = Math.max(0,b.minX-grab.x,grab.x-b.maxX), dy = Math.max(0,b.minY-grab.y,grab.y-b.maxY);
    if (dx*dx + dy*dy >= distance) continue;
    for (const p of anchors(o)) {
      const d = (p.x-grab.x)**2 + (p.y-grab.y)**2;
      if (d < distance) { best = p; distance = d; }
    }
  }
  return best;
}
