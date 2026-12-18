// Вычитание следа ластика из заливки внешнего SVG. PathKit режет сами Безье,
// рамка и координаты результата остаются локальными даже после поворота/отражения.
import type { PathKit, SkPath } from 'pathkit-wasm';
import ClipperLib from 'clipper-lib';
import type { VectorObj } from './types.ts';
import { matBBox, type BBox } from './geom.ts';
import { objectMatrix } from './transform.ts';
import { flatErasures, type ErasureList } from './erasures.ts';
import { withClipBounds } from './clip.ts';
import { protectGaps } from '../files/contour-limits.ts';
import { fitContour } from '../files/contour-fit.ts';

export type VectorCut = 'miss'|'empty'|'mask'|{d:string;bounds:BBox;fillRule:VectorObj['fillRule']};

export function canCutVector(o:VectorObj):boolean {
  // Собственные фигуры с заполненными головками и прямоугольники сохраняют
  // прежний режим ластика.
  return !o.native&&!o.background&&(o.fill!=='none'||o.stroke!=='none'&&o.strokeWidth>0);
}

function hasArea(p:SkPath):boolean {
  const b=p.computeTightBounds();
  if(!Object.values(b).every(Number.isFinite))throw Error('Invalid path bounds');
  return b.fRight>b.fLeft&&b.fBottom>b.fTop;
}

// Развороты пера дают множество самопересечений. Объединяем обводку на
// целочисленной сетке до PathOps: на тесных петлях Float32 теряет пересечения.
function sweepPath(kit:PathKit,path:SkPath,lines:ClipperLib.Paths,r:number):void {
  if(lines.length===1&&lines[0].length<=2){
    const [a,b=a]=lines[0];
    path.moveTo(a.X,a.Y).lineTo(b.X,b.Y);
    if(!path.stroke({width:r*2,cap:kit.StrokeCap.ROUND,join:kit.StrokeJoin.ROUND}))throw Error('Invalid sweep');
    return;
  }
  const scale=1e5;
  const offset=new ClipperLib.ClipperOffset(2,scale*.003),loops:ClipperLib.Paths=[];
  for(const line of lines){
    const points=line.map(p=>({X:Math.round(p.X*scale),Y:Math.round(p.Y*scale)}));
    offset.AddPath(points,ClipperLib.JoinType.jtRound,ClipperLib.EndType.etOpenRound);
  }
  offset.Execute(loops,r*scale);
  if(!loops.length)throw Error('Empty sweep');
  // Сокращаем только границу ластика. Исходные кривые рисунка в подгонке
  // не участвуют. Те же проверки малых петель и просветов, что при печати.
  const polygons=loops.map(loop=>loop.flatMap(p=>[p.X/scale,p.Y/scale]));
  for(const points of protectGaps(polygons,()=>.008)){
    path.moveTo(points[0].x,points[0].y);
    for(const {line,quadratic:q,p1,p2,p3} of fitContour(points)){
      if(line)path.lineTo(p3.x,p3.y);
      else if(q)path.quadTo(q.x,q.y,p3.x,p3.y);
      else path.cubicTo(p1.x,p1.y,p2.x,p2.y,p3.x,p3.y);
    }
    path.close();
  }
}

// Сначала обводим в координатах пера, лишь затем применяем обратную матрицу.
// Разные матрицы у старых масок могут иметь противоположную ориентацию.
function footprint(kit:PathKit,marks:ErasureList):SkPath {
  let total:SkPath|undefined;
  try {
    for(let i=0;i<marks.length;){
      const first=marks[i], [ox,oy,,,r,a=1,b=0,c=0,d=1,e=0,f=0]=first;
      const path=kit.NewPath();
      try {
        const lines:ClipperLib.Paths=[];
        let lastX=NaN,lastY=NaN;
        do {
          const [x,y,u,v]=marks[i++];
          // Skia хранит Float32. На далёком участке холста вычитаем начало
          // до передачи координат в WASM, иначе соседние отсчёты совпадут.
          if(x!==lastX||y!==lastY)lines.push([{X:x-ox,Y:y-oy}]);
          if(u!==x||v!==y)lines.at(-1)!.push({X:u-ox,Y:v-oy});
          lastX=u;lastY=v;
        } while(i<marks.length&&marks[i].length===first.length&&first.every((n,j)=>j<4||n===marks[i][j]));
        sweepPath(kit,path,lines,r);
        path.transform(a,c,a*ox+c*oy+e,b,d,b*ox+d*oy+f,0,0,1);
        if(!total)total=path;
        else if(!total.op(path,kit.PathOp.UNION))throw Error('Invalid union');
      } finally { if(path!==total)path.delete(); }
    }
    return total!;
  } catch(error){total?.delete();throw error;}
}

// toSVGString() в PathKit дробит каждую четверть окружности на 16 сегментов
// и обрезает значащие цифры исходных кривых. Пишем команды напрямую. Конику
// делим пополам в однородных координатах и вписываем касательную кубику.
function pathData(kit:PathKit,p:SkPath,scale:number):string {
  const digits=Math.min(8,Math.max(3,Math.ceil(Math.log10(scale*1000))));
  const number=(x:number)=>{
    if(!Number.isFinite(x))throw Error('Invalid path coordinate');
    return String(Number(x.toFixed(digits)));
  };
  const pair=(x:number,y:number)=>number(x)+' '+number(y);
  let d='',x=0,y=0;
  function conic(cx:number,cy:number,u:number,v:number,w:number,depth=0):void {
    if(!(w>0))throw Error('Invalid conic');
    const k=4*w/(3*(1+w));
    // Для четверти круга ошибка кубики < 0,00028 радиуса. Деление дуги
    // вдвое уменьшает её примерно в 64 раза, в том числе у эллипсов.
    const size=Math.hypot(x-cx,y-cy)+Math.hypot(u-cx,v-cy);
    if(depth<10&&size*scale*Math.pow(1-w,3)>.15){
      const ax=(x+w*cx)/(1+w),ay=(y+w*cy)/(1+w),bx=(u+w*cx)/(1+w),by=(v+w*cy)/(1+w);
      const weight=Math.sqrt((1+w)/2);
      conic(ax,ay,(ax+bx)/2,(ay+by)/2,weight,depth+1);
      conic(bx,by,u,v,weight,depth+1);
    }else{
      d+='C'+pair(x+k*(cx-x),y+k*(cy-y))+' '+pair(u+k*(cx-u),v+k*(cy-v))+' '+pair(u,v);
      x=u;y=v;
    }
  }
  for(const [verb,a,b,c,e,u,v] of p.toCmds()){
    if(verb===kit.CLOSE_VERB){d+='Z';continue;}
    if(verb===kit.CONIC_VERB){conic(a,b,c,e,u);continue;}
    if(verb===kit.MOVE_VERB||verb===kit.LINE_VERB){
      d+=(verb===kit.MOVE_VERB?'M':'L')+pair(a,b);x=a;y=b;
    }else if(verb===kit.QUAD_VERB){
      d+='Q'+pair(a,b)+' '+pair(c,e);x=c;y=e;
    }else if(verb===kit.CUBIC_VERB){
      d+='C'+pair(a,b)+' '+pair(c,e)+' '+pair(u,v);x=u;y=v;
    }else throw Error('Invalid path verb');
  }
  return d.replace(/ -/g,'-');
}

export function cutVector(kit:PathKit,o:VectorObj):VectorCut {
  if(!canCutVector(o)||!o.erasures?.length)return 'mask';
  let ink:SkPath|null=null,eraser:SkPath|undefined;
  try {
    ink=kit.FromSVGString(o.d);
    if(!ink)return 'mask';
    const stroke=o.stroke!=='none'&&o.strokeWidth>0,combined=stroke&&o.fill!=='none';
    if(o.fill!=='none')ink.setFillType(o.fillRule==='evenodd'?kit.FillType.EVENODD:kit.FillType.WINDING);
    if(stroke){
      const outline=combined?ink.copy():ink;
      try {
        const cap={round:kit.StrokeCap.ROUND,square:kit.StrokeCap.SQUARE,butt:kit.StrokeCap.BUTT}[o.linecap];
        const join={round:kit.StrokeJoin.ROUND,bevel:kit.StrokeJoin.BEVEL,miter:kit.StrokeJoin.MITER}[o.linejoin];
        if(!outline.stroke({width:o.strokeWidth,cap,join,miter_limit:4}))return 'mask';
        if(combined&&!ink.op(outline,kit.PathOp.UNION))return 'mask';
      } finally {if(combined)outline.delete();}
    }
    if(o.clip?.length){
      const clip=kit.NewPath();
      try {
        o.clip.forEach(({x,y},i)=>i?clip.lineTo(x,y):clip.moveTo(x,y));
        if(!ink.op(clip.close(),kit.PathOp.INTERSECT))return 'mask';
      } finally {clip.delete();}
    }
    eraser=footprint(kit,flatErasures(o.erasures));
    // Попадание только в рамку (например, в просвет буквы) не переписывает путь.
    const hit=kit.MakeFromOp(ink,eraser,kit.PathOp.INTERSECT);
    if(!hit)return 'mask';
    try {if(!hasArea(hit))return 'miss';}finally{hit.delete();}
    if(!ink.op(eraser,kit.PathOp.DIFFERENCE))return 'mask';
    if(!hasArea(ink))return 'empty';
    // Два слоя краски можно удалить целиком, но нельзя заменить одной заливкой.
    if(combined)return 'mask';
    const {a,b,c,d}=o.matrix,scale=Math.hypot(a,b,c,d);
    const path=pathData(kit,ink,scale);
    if(!path)return 'mask';
    // В индекс попадает точная рамка записанных кривых, включая округление.
    const saved=kit.FromSVGString(path);
    if(!saved)return 'mask';
    try {
      if(!hasArea(saved))return 'mask';
      const {fLeft:minX,fTop:minY,fRight:maxX,fBottom:maxY}=saved.computeTightBounds();
      return {d:path,bounds:{minX,minY,maxX,maxY},fillRule:ink.getFillTypeString()};
    } finally {saved.delete();}
  } catch {return 'mask';}
  finally {ink?.delete();eraser?.delete();}
}

export function applyCut(o:VectorObj,cut:VectorCut):VectorObj|null {
  if(cut==='mask')return o;
  if(cut==='empty')return null;
  const {erasures,...base}=o;
  if(cut==='miss')return base;
  const next={...base,...cut,fill:o.fill==='none'?o.stroke:o.fill,stroke:'none',strokeWidth:0};
  return withClipBounds({...next,bbox:matBBox(objectMatrix(next),next.bounds)});
}
