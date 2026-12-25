// Экспортная аппроксимация замкнутого B-сплайна. Исходные отсчёты/контуры не меняются.
// Дуги → точная вспомогательная ломаная → объединение перекрытий → короткие Безье.
// Ширина пера и близкие границы ограничивают ошибку только в своём участке;
// выше 3 px их защита ослабляется постепенно, только в экспортной копии.
import type { Loops } from '../core/outline.ts';
import ClipperLib from 'clipper-lib';
import {fitContour,fitInkContour,curvesSvg,type Curve} from './contour-fit.ts';
import {widthLimit,protectGaps} from './contour-limits.ts';
import {contourDetailLoss} from './export-options.ts';

function distance2(x:number,y:number,ax:number,ay:number,bx:number,by:number):number {
  const dx=bx-ax,dy=by-ay,t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1)));
  return (x-ax-t*dx)**2+(y-ay-t*dy)**2;
}
function flattenContour(loop:Float32Array,errorAt:(x:number,y:number)=>number,maxPoints=Infinity):number[] {
  const n=loop.length/2;if(n<3)return [];
  let x=(loop[0]+loop[loop.length-2])/2,y=(loop[1]+loop[loop.length-1])/2;
  const points:number[]=[x,y];
  const flatten=(ax:number,ay:number,cx:number,cy:number,bx:number,by:number,depth=0):void=>{
    if(points.length/2>maxPoints)return;
    const allowed=Math.min(errorAt(ax,ay),errorAt(cx,cy),errorAt(bx,by));
    // Выпуклость расстояния до отрезка даёт предел 2t(1−t)·distance(control, chord).
    const error=Math.sqrt(distance2(cx,cy,ax,ay,bx,by))/2;
    if(depth>=18||error<=allowed){
      if(Math.hypot(bx-points.at(-2)!,by-points.at(-1)!)>1e-10)points.push(bx,by);return;
    }
    const ux=(ax+cx)/2,uy=(ay+cy)/2,vx=(cx+bx)/2,vy=(cy+by)/2,mx=(ux+vx)/2,my=(uy+vy)/2;
    flatten(ax,ay,ux,uy,mx,my,depth+1);flatten(mx,my,vx,vy,bx,by,depth+1);
  };
  for(let i=0;i<n;i++){
    const j=(i+1)%n,cx=loop[2*i],cy=loop[2*i+1],bx=(cx+loop[2*j])/2,by=(cy+loop[2*j+1])/2;
    flatten(x,y,cx,cy,bx,by);x=bx;y=by;
  }
  if(points.length/2<=maxPoints&&Math.hypot(points[0]-points.at(-2)!,points[1]-points.at(-1)!)<1e-9)points.splice(-2);
  return points;
}

// На стыках почти совпавших отпечатков после union остаются микроскопические
// отверстия. Clipper обходит их в отрицательном направлении. Внешние петли
// (в том числе точки) и длинные узкие просветы оставляем при любой площади.
function microHole(p:number[],limit:(x:number,y:number)=>number,worldScale:number):boolean {
  const x=p[0],y=p[1];
  let minX=x,maxX=x,minY=y,maxY=y,twiceArea=0;
  for(let i=2;i<p.length;i+=2){
    const u=p[i],v=p[i+1];
    minX=Math.min(minX,u);maxX=Math.max(maxX,u);minY=Math.min(minY,v);maxY=Math.max(maxY,v);
    // Считаем относительно первой вершины, чтобы не вычитать большие площади.
    twiceArea+=(p[i-2]-x)*(v-y)-(p[i-1]-y)*(u-x);
  }
  if(twiceArea>=0)return false;
  // На стандартном допуске и выше площадь ограничена квадратом 0,004 × 0,004 px,
  // диагональ рамки — 0,048 px. При более точном экспорте оба порога уменьшаются.
  const tolerance=Math.min(.12/worldScale,limit(x,y));
  return Math.hypot(maxX-minX,maxY-minY)<=.4*tolerance&&-twiceArea<=2*(tolerance/30)**2;
}

export function contourCurves(loops:Loops,tolerance:number,pts?:Float32Array,compactThin=false,detailLoss=contourDetailLoss(tolerance),shorten=false,inkScale?:number):Curve[][] {
  const limit=widthLimit(pts,tolerance,compactThin,detailLoss);
  // При разбиении ломаной ограничение 0,005 px часто строже любой
  // местной толщины. Учитываем его до поиска в R-дереве.
  const errorAt=(x:number,y:number)=>limit(x,y,.005/.06)*.06;
  const polygons:number[][]=[];
  // При аномальном растяжении или множестве пересечений исходный контур дешевле.
  let remaining=shorten?32768:Infinity;
  for(const loop of loops){
    const p=flattenContour(loop,errorAt,remaining);
    if(shorten&&p.length<6)return [];
    if(p.length>=6)polygons.push(p);
    remaining-=p.length/2;
    if(remaining<0)return [];
  }
  // Ручка закрывает тесные завитки перекрывающимися дисками. Их внутренние границы
  // не видны: объединение внутри одного штриха убирает большую часть записи.
  let max=1;for(const p of polygons)for(const v of p)max=Math.max(max,Math.abs(v));
  const scale=Math.min(1000000,1e13/max);
  const merged=polygons.length&&scale*tolerance>100?unionPolygons(polygons,scale,true):undefined;
  // Сначала защищаем все просветы. Тогда исчезновение микропетли не меняет
  // допуск для соседних вершин и подгонку остальных кривых штриха.
  const contours=protectGaps(merged??polygons,limit,detailLoss);
  const visible=inkScale&&merged&&merged.length>1
    ?contours.filter((_,i)=>!microHole(merged[i],limit,inkScale)):contours;
  return visible.map(shorten?fitInkContour:fitContour);
}

function unionPaths(paths:ClipperLib.Paths,checkWinding=false):ClipperLib.Paths|undefined {
  const clipper=new ClipperLib.Clipper(),solution:ClipperLib.Paths=[];
  clipper.AddPaths(paths,ClipperLib.PolyType.ptSubject,true);
  const {pftNonZero,pftPositive}=ClipperLib.PolyFillType;
  const union=(rule:ClipperLib.PolyFillType)=>clipper.Execute(ClipperLib.ClipType.ctUnion,solution,rule,rule);
  if(checkWinding&&(!union(pftPositive)||solution.length))return;
  if(union(pftNonZero))return solution;
}

function integerPath(p:number[],scale:number):ClipperLib.Path {
  const path:ClipperLib.Path=[];
  for(let i=0;i<p.length;i+=2)path.push({X:Math.round(p[i]*scale),Y:Math.round(p[i+1]*scale)});
  return path;
}

function unionPolygons(polygons:number[][],scale:number,batch=false):number[][]|undefined {
  const paths=polygons.map(p=>integerPath(p,scale));
  let solution:ClipperLib.Paths|undefined;
  if(batch&&paths.length>32){
    // У обычной ленты и её дисков обход отрицательный. Если в каждой порции
    // winding везде ≤ 0, объединение их заливок равно общему nonzero. Проверяем
    // это и для вывернутых петель: встречный обход требует общего расчёта.
    const parts:ClipperLib.Paths=[];
    for(let i=0;i<paths.length;i+=32){
      const merged=unionPaths(paths.slice(i,i+32),true);
      if(!merged)break;
      parts.push(...merged);
      if(i+32>=paths.length)solution=unionPaths(parts);
    }
  }
  solution??=unionPaths(paths);
  if(!solution?.length)return;
  const result:number[][]=[];
  for(const path of solution){
    if(path.length<3)continue;
    const points:number[]=[];
    for(const v of path)points.push(v.X/scale,v.Y/scale);
    result.push(points);
  }
  return result;
}

function perimeter(p:number[]):number {
  let length=0;
  for(let i=0,j=p.length-2;i<p.length;j=i,i+=2)length+=Math.hypot(p[i]-p[j],p[i+1]-p[j+1]);
  return length;
}

function sameFill(a:number[],b:number[],scale:number):boolean {
  const clipper=new ClipperLib.Clipper(),diff:ClipperLib.Paths=[];
  clipper.AddPath(integerPath(a,scale),ClipperLib.PolyType.ptSubject,true);
  clipper.AddPath(integerPath(b,scale),ClipperLib.PolyType.ptClip,true);
  const rule=ClipperLib.PolyFillType.pftNonZero;
  return clipper.Execute(ClipperLib.ClipType.ctXor,diff,rule,rule)&&diff.length===0;
}

/** У одиночной полосы сохраняем редактируемую ось. У перекрывающихся полос
 * внутренние рёбра исчезают при объединении nonzero. Остаются границы краски и отверстий. */
export function inkBoundary(loops:Loops,worldScale:number,exact:(loops:Loops,precision:number,units:number)=>string,worldTolerance=.004,units=1):string|undefined {
  const tolerance=worldTolerance/Math.max(1,worldScale);
  let max=1;
  for(const loop of loops)for(const v of loop)max=Math.max(max,Math.abs(v));
  const scale=Math.min(1000/tolerance,1e13/max);
  // При таком растяжении даже восемь знаков координаты и сетка Clipper уже грубее допуска.
  if(!loops.length||tolerance<1e-7||scale*tolerance<100)return;
  // Для рабочего SVG с округлением до тысячных оставляем запас на округление.
  const error=tolerance*(worldTolerance===.01 ? .18 : .24);
  const polygons=loops.map(p=>flattenContour(p,()=>error));
  const merged=unionPolygons(polygons,scale,true);
  if(!merged?.length)return;
  // На непересекающемся контуре длину меняет лишь округление вершин сеткой Clipper.
  const rounding=polygons.reduce((n,p)=>n+p.length,0)/scale;
  const lengths=polygons.map(perimeter),boundary=merged.reduce((sum,p)=>sum+perimeter(p),0);
  if(lengths.reduce((sum,n)=>sum+n,0)-boundary<=rounding)return;
  // Повтор одной полосы или штрихи внутри неё: исходные Безье её границы уже точны.
  if(merged.length===1){
    const i=polygons.findIndex((p,i)=>Math.abs(lengths[i]-boundary)<=rounding&&sameFill(p,merged[0],scale));
    if(i>=0)return exact([loops[i]],Math.min(8,3+Math.ceil(Math.log10(Math.max(1,worldScale)))),units);
  }
  const paths=protectGaps(merged,()=>tolerance).map(p=>curvesSvg(fitContour(p),3,units));
  if(paths.every(d=>d!==null))return paths.join('');
}

/** Обычный короткий росчерк не окупает геометрическое объединение. Ищем ход
 * по уже пройденному месту. Грубая сетка только отбирает штрихи для проверки:
 * окончательную границу определяет исходный контур, включая весь нажим. */
export function retracesInk(pts:Float32Array):boolean {
  if(pts.length<9)return false;
  let minX=pts[0],maxX=minX,minY=pts[1],maxY=minY,width=pts[2],length=0;
  for(let i=3;i<pts.length;i+=3){
    const x=pts[i],y=pts[i+1];
    minX=Math.min(minX,x);maxX=Math.max(maxX,x);
    minY=Math.min(minY,y);maxY=Math.max(maxY,y);
    width=Math.max(width,pts[i+2]);length+=Math.hypot(x-pts[i-3],y-pts[i-2]);
  }
  const span=Math.max(maxX-minX,maxY-minY);
  if(!span||length<1.15*Math.hypot(maxX-minX,maxY-minY))return false;
  const cell=Math.max(span/32,Math.min(width,span/4)),visits=new Map<number,number>();
  // На коротких штрихах несколько пересечений обычно меньше самой записи
  // новых границ. У длинной штриховки даже небольшая доля повторов окупается.
  const fraction=Math.min(.4,18/(pts.length/3));
  const target=length*fraction;
  let travelled=0,covered=0,previous=-1,revisiting=false;
  for(let i=3;i<pts.length;i+=3){
    const x=pts[i-3],y=pts[i-2],dx=pts[i]-x,dy=pts[i+1]-y;
    const distance=Math.hypot(dx,dy),steps=Math.max(1,Math.ceil(distance/cell)),step=distance/steps;
    for(let j=1;j<=steps;j++){
      const t=j/steps;
      const key=Math.floor((x+dx*t-minX)/cell)+34*Math.floor((y+dy*t-minY)/cell);
      travelled+=step;
      if(key!==previous){
        const last=visits.get(key);
        revisiting=last!==undefined&&travelled-last>2*cell;
        previous=key;
      }
      visits.set(key,travelled);
      if(revisiting){covered+=step;if(covered>=target)return true;}
    }
  }
  return false;
}
export function compactContours(loops:Loops,tolerance:number,precision:number,fallback:(loops:Loops,precision:number)=>string,pts?:Float32Array,compactThin=false,detailLoss=contourDetailLoss(tolerance)):string {
  if(tolerance<=0)return fallback(loops,precision);
  // Чрезвычайно малый ручной допуск: точная запись дешевле поиска миллионов дуг.
  if(tolerance<.0001)return fallback(loops,Math.max(precision,8));
  const curves=contourCurves(loops,tolerance,pts,compactThin,detailLoss),parts=curves.map(p=>curvesSvg(p,precision));
  let safePrecision=Math.max(precision,3);
  for(const loop of curves)for(const c of loop)safePrecision=Math.min(8,Math.max(safePrecision,Math.ceil(-Math.log10(Math.max(c.tolerance,1e-8)*.12))));
  const original=fallback(loops,safePrecision);
  if(!parts.length||parts.some(p=>p===null))return original;
  const compact=parts.join('');
  return compact.length<original.length?compact:original;
}
