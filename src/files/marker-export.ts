// Сжатие готового пятна при экспорте с потерями, в том числе после повторного открытия.
// Разбираем только команды, которые пишут curvesSvg и loopsToSvg.
import { parsePathData } from 'svgo/lib/path.js';
import { bezierPoints } from '../core/bezier.ts';
import { identity } from '../core/shapes.ts';
import type { Pt } from '../core/geom.ts';
import { fitContour, curvesSvg } from './contour-fit.ts';
import { protectGaps } from './contour-limits.ts';
import { contourDetailLoss } from './export-options.ts';

export function compactMarkerPath(d:string,scale:number,tolerance:number,precision:number):string {
  const local=tolerance/scale;
  if(local<.0001)return d;
  const polygons:number[][]=[];
  let x=0,y=0,control:Pt|undefined,polygon:number[]=[];
  for(const {command,args} of parsePathData(d)){
    const op=command.toUpperCase(),relative=command!==op;
    const point=(i:number):Pt=>({x:args[i]+(relative?x:0),y:args[i+1]+(relative?y:0)});
    if(op==='Z'){
      if(polygon.length<6)return d;
      if(x===polygon[0]&&y===polygon[1])polygon.length-=2;
      if(polygon.length<6)return d;
      polygons.push(polygon);[x,y]=polygon;polygon=[];control=undefined;
      continue;
    }
    if(op==='Q'||op==='T'||op==='C'){
      const end=point(args.length-2);
      const first=op==='T'?{x:2*x-(control?.x??x),y:2*y-(control?.y??y)}:point(0);
      const controls=op==='C'?[first,point(2)]:[first];
      const offset=(p:Pt)=>({x:p.x-x,y:p.y-y});
      const pts=bezierPoints(offset(end),controls.map(offset),{...identity(),e:x,f:y},1,Math.min(.005/scale,local*.06));
      for(let i=3;i<pts.length;i+=3)polygon.push(pts[i],pts[i+1]);
      control=op==='C'?undefined:first;
      ({x,y}=end);
    }else{
      if(op==='M'&&polygon.length)return d;
      if(op==='H')x=args[0]+(relative?x:0);
      else if(op==='V')y=args[0]+(relative?y:0);
      else if(op==='M'||op==='L')({x,y}=point(0));
      else return d;
      polygon.push(x,y);control=undefined;
    }
  }
  if(polygon.length||!polygons.length)return d;
  const paths=protectGaps(polygons,()=>local,contourDetailLoss(tolerance)).map(p=>curvesSvg(fitContour(p),precision));
  if(paths.some(p=>!p))return d;
  const compact=paths.join('');
  return compact.length<d.length?compact:d;
}
