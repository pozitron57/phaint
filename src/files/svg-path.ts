// Точная запись общих контуров для SVG и печати в PDF.
import type { Loops } from '../core/outline.ts';

/** Та же геометрия квадратичных кривых, что в view/draw.ts. */
export function loopsToSvg(loops: Loops, precision=3, units=1): string {
  const out: string[] = [];
  const coarse=precision!==3,grid=10**precision,unit=(coarse?grid*2:1000)/units;
  const number=(value:number)=>{const s=String(value/unit);return value>0&&value<unit?s.slice(1):value<0&&value>-unit?'-'+s.slice(2):s;};
  const pair=(x:number,y:number)=>number(x)+(y<0?'':' ')+number(y);
  for (const p of loops) {
    const n = p.length / 2;
    if (n < 3) continue;
    // В экспортных пресетах сначала округляем контрольный многоугольник, затем берём
    // середины рёбер. Поэтому T остаётся точным отражением и не накапливает ошибку.
    let cx=coarse?Math.round(p[0]*grid)*2:0,cy=coarse?Math.round(p[1]*grid)*2:0;
    let x=coarse?(Math.round(p[p.length-2]*grid)*2+cx)/2:Math.round((p[p.length-2]+p[0])*500);
    let y=coarse?(Math.round(p[p.length-1]*grid)*2+cy)/2:Math.round((p[p.length-1]+p[1])*500),previous='M';
    out.push('M'+pair(x,y));
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      // Контрольная точка следующего сегмента — отражение предыдущей: команда T
      // почти вдвое короче Q. Каждые 16 сегментов Q ограничивает накопление округления.
      const nextCX=coarse?Math.round(p[2*j]*grid)*2:0,nextCY=coarse?Math.round(p[2*j+1]*grid)*2:0;
      const nx=coarse?(cx+nextCX)/2:Math.round((p[2*i]+p[2*j])*500);
      const ny=coarse?(cy+nextCY)/2:Math.round((p[2*i+1]+p[2*j+1])*500),q=i%16===0;
      const rx=nx-x,ry=ny-y,upper=q?'Q':'T',lower=q?'q':'t';
      let absolute=pair(nx,ny),relative=pair(rx,ry);
      // Без промежуточных массивов и регулярных выражений на каждой паре координат.
      if(q){if(!coarse){cx=Math.round(p[2*i]*1000);cy=Math.round(p[2*i+1]*1000);}absolute=pair(cx,cy)+(nx<0?'':' ')+absolute;relative=pair(cx-x,cy-y)+(rx<0?'':' ')+relative;}
      const a=(previous===upper?(absolute[0]==='-'?'':' '):upper)+absolute;
      const r=(previous===lower?(relative[0]==='-'?'':' '):lower)+relative,useRelative=r.length<a.length;
      out.push(useRelative?r:a);previous=useRelative?lower:upper;x=nx;y=ny;
      if(coarse){cx=nextCX;cy=nextCY;}
    }
    out.push('Z');
  }
  return out.join('');
}
