// Разбиение оси для контура и расчёта его границ.
export interface DashStyle { length: number; gap: number; round: boolean; offset?: number; dots?:boolean }

/** Штрихи длиной вдоль осевой линии, независимо от частоты отсчётов пера. */
export function dashedPoints(pts: Float32Array, dash?: DashStyle, bendsOnly=false): Float32Array[] {
  if(!dash || pts.length<6)return [pts];
  if(dash.dots){
    const spacing=Math.max(.1,dash.gap),out:Float32Array[]=[];
    let at=((-(dash.offset??0)%spacing)+spacing)%spacing;
    for(let i=3;i<pts.length;i+=3){
      const x=pts[i-3],y=pts[i-2],w=pts[i-1],dx=pts[i]-x,dy=pts[i+1]-y,dw=pts[i+2]-w,len=Math.hypot(dx,dy);
      if(len<1e-9)continue;
      while(at<=len+1e-8){const t=Math.min(1,at/len);out.push(Float32Array.of(x+dx*t,y+dy*t,w+dw*t));at+=spacing;}
      at-=len;
    }
    return out.length?out:[pts.slice(0,3)];
  }
  const length=Math.max(.1,dash.length),gap=Math.max(.1,dash.gap),period=length+gap;
  let phase=((dash.offset??0)%period+period)%period;
  const out:Float32Array[]=[];let part:number[]=[];
  const flush=()=>{if(part.length>=(bendsOnly?9:6))out.push(Float32Array.from(part));part=[];};
  for(let i=3;i<pts.length;i+=3){
    const x=pts[i-3],y=pts[i-2],w=pts[i-1],dx=pts[i]-x,dy=pts[i+1]-y,dw=pts[i+2]-w;
    const len=Math.hypot(dx,dy);if(len<1e-9)continue;
    let at=0;
    while(at<len-1e-8){
      // Для рамки нужны лишь части с поворотом. Прямые штрихи внутри одного
      // длинного отрезка пропускаем сразу, в том числе при чтении файла.
      if(bendsOnly&&phase===0&&len-at>=period){
        at+=Math.floor((len-at)/period)*period;
        continue;
      }
      const ink=phase<length-1e-8, boundary=ink?length:period;
      const take=Math.min(len-at,Math.max(1e-8,boundary-phase));
      if(ink){if(!part.length){const t=at/len;part.push(x+dx*t,y+dy*t,w+dw*t);}const t=(at+take)/len;part.push(x+dx*t,y+dy*t,w+dw*t);}
      at+=take;phase+=take;
      if(phase>=length-1e-8&&ink)flush();
      if(phase>=period-1e-8)phase=0;
    }
  }
  flush();return out;
}
