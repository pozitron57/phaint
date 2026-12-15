// Общий режим сетки: Alt временно обращает настройку; начало/центр фиксируются при касании.
import type { Mat, Pt } from './geom.ts';

export const DEFAULT_GRID_STEP = 24;

export function gridSnap(defaultOn:boolean,alt:boolean):boolean {return defaultOn!==alt;}

export function snapPoint(p:Pt,step:number):Pt {
  return {x:Math.round(p.x/step)*step||0,y:Math.round(p.y/step)*step||0};
}

/** Для окружности проверяем обе оси сразу, для полуоси эллипса — только её направление.
 * Если центр между узлами, выбираем край, которому ближе всего до линии сетки. */
export function snapRadius(radius:number,step:number|null,...center:[number]|[number,number]):number {
  if(step===null||radius===0)return radius;
  let best=0,error=Infinity;
  for(const c of center)for(const edge of [c-radius,c+radius]){
    const candidate=Math.abs(Math.round(edge/step)*step-c);
    const distance=Math.abs(candidate-radius);
    // На середине между двумя радиусами округляем вверх, как длину отрезка.
    if(distance<error||distance===error&&candidate>best){best=candidate;error=distance;}
  }
  return best;
}

/** Амплитуда на холсте — расстояние от вершины до средней линии, в том числе после растяжения. */
export function snapSineAmplitude(amplitude:number,frame:Mat,step:number):number {
  const heightScale=Math.abs(frame.a*frame.d-frame.b*frame.c)/Math.hypot(frame.a,frame.b);
  const cell=step/heightScale;
  return Math.round(amplitude/cell)*cell;
}

/** frame задаёт мировые координаты. На горизонтали сетки выбираем ближайший допустимый узел. */
export function snapSinePeriod(period:number,frame:Mat,step:number|null):number {
  const minimum=12;
  period=Math.max(minimum,period);
  if(step===null||Math.abs(frame.b)>1e-9*Math.abs(frame.a))return period;
  const row=frame.f/step;
  if(Math.abs(row-Math.round(row))>1e-8)return period;
  // Считаем вдоль направления волны: отражённая влево синусоида имеет ту же нижнюю границу периода.
  const scale=Math.abs(frame.a),origin=frame.e*Math.sign(frame.a);
  const node=Math.round((origin+scale*period)/step);
  const first=Math.ceil((origin+scale*minimum)/step);
  return (Math.max(first,node)*step-origin)/scale;
}

/** start — исходное касание; anchor — уже зафиксированное начало, которое Alt не меняет. */
export function snapSegment(start:Pt,end:Pt,step:number,grid:boolean,angle:boolean,anchor:Pt=start):{start:Pt;end:Pt} {
  if(!angle)return {start:anchor,end:grid?snapPoint(end,step):end};
  // Направление берём от исходного касания: Alt не переключает уже выбранный угол.
  const dx=end.x-start.x,dy=end.y-start.y,theta=Math.round(Math.atan2(dy,dx)/(Math.PI/12))*Math.PI/12;
  const length=Math.hypot(dx,dy),r=grid?Math.round(length/step)*step:length;
  return {start:anchor,end:{x:anchor.x+Math.cos(theta)*r,y:anchor.y+Math.sin(theta)*r}};
}
