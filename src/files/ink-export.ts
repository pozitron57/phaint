// Геометрия только видимой копии D/F в SVG и PDF. Редактируемые точки не меняются.
import type { StrokeObj } from '../core/types.ts';
import { strokeLoops } from '../core/shapes.ts';
import type { Loops } from '../core/outline.ts';
import { contourCurves } from './contour-export.ts';
import { fitInkAxis, type Curve, type ContourPoint } from './contour-fit.ts';
import { matrixScale, MAX_INK_TOLERANCE, type inkOptions } from './export-options.ts';

type Options=ReturnType<typeof inkOptions>;
type Point={x:number;y:number};
export interface InkPath {
  d:string;
  /** Масштаб записи координат. Маска и обрезка остаются в системе объекта. */
  units:number;
  world:boolean;
  /** При отсутствии ширины закрашиваем замкнутые контуры. */
  width?:number;
  pad:number;
}

/** По длине, а не по времени: частые отсчёты на медленных участках не перевешивают.
 * Интегрируем ширину и её квадрат при линейном изменении вдоль каждого отрезка. */
export function inkStrokeWidth(o:StrokeObj,options:Options):number|undefined {
  const {inkMode}=options;
  if(inkMode==='pressure'||inkMode==='mixed'&&o.nibAngle!==undefined)return;
  if(inkMode==='uniform')return options.inkWidth;
  const p=o.pts;
  let length=0,sum=0,squares=0,widest=p[2];
  for(let i=3;i<p.length;i+=3){
    const d=Math.hypot(p[i]-p[i-3],p[i+1]-p[i-2]),a=p[i-1],b=p[i+2];
    length+=d;sum+=d*(a+b)/2;squares+=d*(a*a+a*b+b*b)/3;widest=Math.max(widest,b);
  }
  // При нескольких отсчётах на месте холст показывает наибольший отпечаток.
  const width=length?sum/length:widest;
  if(inkMode==='mixed'&&length&&squares/length-width*width>(.16*width)**2)return;
  return width>0?width:undefined;
}

const number=(x:number)=>Number.isInteger(x)?String(x):String(Number(x.toFixed(7))).replace(/^0\./,'.').replace(/^-0\./,'-.');

/** Сначала округляем абсолютные координаты, затем вычисляем приращения.
 * Даже на длинной линии ошибка не накапливается. На узких просветах автоматически
 * добавляем дробные разряды. Общий узел учитывает допуски обеих кривых. */
function pathData(a:Curve[],closed:boolean,units:number,ox:number,oy:number):string {
  const snap=(p:Point,t:number):Point=>{
    const x=(p.x+ox)*units,y=(p.y+oy)*units;
    for(let f=1;f<=1e7;f*=10){
      const rx=Math.round(x*f)/f,ry=Math.round(y*f)/f;
      if(Math.hypot(x-rx,y-ry)<=.21*t*units)return {x:rx,y:ry};
    }
    return {x,y};
  };
  const last=a.at(-1)!;
  let from=snap(a[0].p0,closed?Math.min(last.tolerance,a[0].tolerance):a[0].tolerance);
  const first=from;
  let state='',path='M'+number(from.x)+' '+number(from.y);
  const append=(command:string,values:number[])=>{
    path+=(command===state?' ':command)+values.map(number).join(' ');state=command;
  };
  const relative=(p:Point)=>[p.x-from.x,p.y-from.y];
  for(let i=0;i<a.length;i++){
    const c=a[i],t=c.tolerance;
    const to=closed&&c===last?first:snap(c.p3,Math.min(t,a[i+1]?.tolerance??t));
    const [dx,dy]=relative(to);
    if(c.line){
      if(closed&&c===last)break; // Прямое замыкание уже включено в Z.
      if(!dx)append('v',[dy]);
      else if(!dy)append('h',[dx]);
      else append('l',[dx,dy]);
    }else if(c.quadratic)append('q',[...relative(snap(c.quadratic,t)),dx,dy]);
    else append('c',[...relative(snap(c.p1,t)),...relative(snap(c.p2,t)),dx,dy]);
    from=to;
  }
  return path.replaceAll(' -','-')+(closed?'Z':'');
}

function originalAxis(p:Float32Array):string {
  let d='M'+p[0]+' '+p[1];
  for(let i=3;i<p.length;i+=3)d+=' '+p[i]+' '+p[i+1];
  return d;
}

/** И экспорт, и оценка размера расходуют один и тот же бюджет в порядке z.
 * После его исчерпания штрихи записываются с исходными узлами. */
export const INK_FIT_POINTS=500000;
export function inkFitBudget(){
  let remaining=INK_FIT_POINTS;
  return (points:number)=>{
    if(points>8192||points>remaining)return false;
    remaining-=points;
    return true;
  };
}

export function inkExporter(options:Options,areaScale:number,exact:(loops:Loops,precision:number,units:number)=>string) {
  // До прежнего края шкалы сохраняем защиту узких просветов. Дальше постепенно
  // ослабляем местные ограничения толщины и просветов, иначе у тонких штрихов
  // новый допуск почти не влияет на число точек.
  const detailLoss=Math.max(0,options.inkTolerance-.5)/(MAX_INK_TOLERANCE-.5);
  // На больших листах ограничиваем только поиск, остаток записываем без потери точек.
  const fits=inkFitBudget();
  return (o:StrokeObj):InkPath=>{
    const p=o.pts,width=inkStrokeWidth(o,options),pad=width?width/2:0;
    const scale=Math.max(1,matrixScale(o.matrix)*areaScale);
    const tolerance=options.inkTolerance/scale;
    // На слишком редкой сетке узкие места требуют дробных координат и файл растёт.
    const minUnits=width===undefined?8:4;
    const units=tolerance?Math.min(65536,Math.max(minUnits,2**Math.ceil(Math.log2(3.4/tolerance)))):1;
    const world=!o.matrix&&!o.clip&&!o.erasures?.length&&o.opacity===undefined&&Math.max(Math.abs(o.ox),Math.abs(o.oy))*units<1e7;
    const encode=(curves:Curve[],closed:boolean)=>pathData(curves,closed,units,world?o.ox:0,world?o.oy:0);
    const compact=tolerance>=.0001&&fits(p.length/3);

    // Пунктир, точки и плоские торцы формируем тем же способом, что на холсте.
    // Отдельный отпечаток иначе пропадает при оптимизации пути нулевой длины.
    let stroke=o;
    if(width!==undefined){
      let dot=true;
      for(let i=3;i<p.length;i+=3)if(p[i]!==p[0]||p[i+1]!==p[1]){dot=false;break;}
      if(!dot&&!o.dash){
        if(!compact)return {d:originalAxis(p),units:1,world:false,width,pad};
        const points:ContourPoint[]=[];
        for(let i=0;i<p.length;i+=3){
          const x=p[i],y=p[i+1],prev=points.at(-1);
          if(!prev||x!==prev.x||y!==prev.y)points.push({x,y,tolerance:Math.min(tolerance,width*(.2+.35*detailLoss))});
        }
        return {d:encode(fitInkAxis(points),false),units,world,width,pad};
      }
      const pts=p.slice();
      for(let i=2;i<p.length;i+=3)pts[i]=width;
      stroke={...o,pts,brush:'round',nibAngle:undefined,nibAspect:undefined};
    }
    const loops=strokeLoops(stroke);
    if(compact&&loops.reduce((n,loop)=>n+loop.length/2,0)<=16384){
      const curves=contourCurves(loops,tolerance,stroke.pts,options.inkTolerance>=.25,detailLoss,true,
        width===undefined?scale:undefined);
      if(curves.length&&curves.every(loop=>loop.length))return {d:curves.map(loop=>encode(loop,true)).join(''),units,world,pad};
    }
    // У исходного B-сплайна сохраняются все вершины. Целая сетка вдвое плотнее,
    // чтобы середины рёбер также были целыми и не требовали десятичной точки.
    const precision=Math.min(8,4+Math.ceil(Math.log10(scale))),grid=2*10**precision;
    return {d:exact(loops,precision,grid),units:grid,world:false,pad};
  };
}
