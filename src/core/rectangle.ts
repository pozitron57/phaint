// Прямоугольник задан диагональю в frame. Радиус и толщина считаются после растяжения,
// поэтому скругления остаются круглыми, а толщина одинакова на всех четырёх сторонах.
import { segmentOutline, strokeOutline, type Loops } from './outline.ts';
import type { ShapeData } from './shapes.ts';

function boundary(s:ShapeData,offset:number,axis=false):number[] {
  const {frame:m,length,height}=s;
  const sx=Math.hypot(m.a,m.b),sy=Math.hypot(m.c,m.d);
  const w=Math.abs(length)*sx,h=Math.abs(height)*sy;
  if(w+2*offset<=0||h+2*offset<=0)return [];
  const ux=m.a/sx,uy=m.b/sx,vx=m.c/sy,vy=m.d/sy;
  const x0=Math.min(0,length)*sx-offset,y0=Math.min(0,height)*sy-offset;
  const x1=x0+w+2*offset,y1=y0+h+2*offset;
  const radius=(s.cornerRound??0)*Math.min(w,h)/2;
  const r=radius===0?0:Math.max(0,radius+offset);
  const n=Math.min(256,Math.max(8,Math.ceil(Math.sqrt(r)*3)));
  const points:number[]=[];
  const add=(x:number,y:number)=>points.push(m.e+ux*x+vx*y,m.f+uy*x+vy*y);
  for(let i=0;i<4;i++){
    const right=i===1||i===2,bottom=i>=2;
    const x=right?x1:x0,y=bottom?y1:y0;
    if(!r){
      // Удвоенная вершина не сглаживается при переводе петли в квадратичные кривые.
      add(x,y);if(!axis)add(x,y);
    }else{
      const cx=x+(right?-r:r),cy=y+(bottom?-r:r);
      for(let j=0;j<=n;j++){
        const angle=(i-2+j/n)*Math.PI/2;
        add(cx+r*Math.cos(angle),cy+r*Math.sin(angle));
      }
    }
  }
  // Обход как у обычного штриха, в том числе после отражения. Заливка и штрихи
  // одного цвета должны складываться при nonzero.
  if(m.a*m.d>m.b*m.c)reversePairs(points);
  return points;
}

function reversePairs(points:number[]):void {
  for(let i=0,j=points.length-2;i<j;i+=2,j-=2){
    [points[i],points[j]]=[points[j],points[i]];
    [points[i+1],points[j+1]]=[points[j+1],points[i+1]];
  }
}

export function rectanglePoints(s:ShapeData,width:number):Float32Array {
  const path=boundary(s,0,true),pts:number[]=[];
  if(!path.length)return Float32Array.of(0,0,width);
  for(let i=0;i<path.length;i+=2)pts.push(path[i],path[i+1],width);
  pts.push(path[0],path[1],width);
  return Float32Array.from(pts);
}

export function rectangleLoops(s:ShapeData,width:number,dashes?:Float32Array[],round=true):Loops {
  if(!s.length||!s.height)return [];
  if(dashes){
    const loops:Loops=s.filled?[Float32Array.from(boundary(s,0))]:[];
    for(const p of dashes){
      if(p.length===3)loops.push(...strokeOutline(p));
      // Разбиваем на прямые, чтобы сглаживание штриха не изгибало стороны у угла.
      for(let i=3;i<p.length;i+=3)loops.push(...segmentOutline(p.subarray(i-3,i+3),round||i>3,round||i+3<p.length));
    }
    return loops;
  }
  const outer=boundary(s,width/2),inner=s.filled?[]:boundary(s,-width/2);
  if(!inner.length)return [Float32Array.from(outer)];
  reversePairs(inner);
  return [Float32Array.from(outer),Float32Array.from(inner)];
}
