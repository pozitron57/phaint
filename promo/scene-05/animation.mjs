// Постановочный финал. Из последнего кадра синусоиды возвращаются штрихи исходного Phaint.svg.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCanvas, loadImage, Path2D } from '@napi-rs/canvas';
import { fountainOutline } from '../../src/core/outline.ts';
import { loopsToSvg, nativeSvgData } from '../../src/files/codec.ts';
import { paper, encode } from '../scene-01/animation.mjs';
import { ink } from '../scene-01/lettering.mjs';

const logo={x:78,y:217,scale:.88};
const blend=(a,b,u)=>a+(b-a)*u;
function ease(value,from=0,to=1) {
  const u=Math.max(0,Math.min(1,(value-from)/(to-from)));
  return u*u*(3-2*u);
}
function mixColor(from,to,u) {
  const channel=i=>Math.round(blend(parseInt(from.slice(i,i+2),16),parseInt(to.slice(i,i+2),16),u));
  return 'rgb('+[1,3,5].map(channel).join(',')+')';
}
const path=(o,pts=o.pts)=>new Path2D(loopsToSvg(fountainOutline(pts,o.nibAngle,o.nibAspect),3));
// Начало, конец и смещение середины дуги. Штрихи одной буквы летят вместе, точка i запаздывает.
const motions={
  1:[.00,.70,-43,-20],2:[.00,.70,-43,-20],3:[.02,.82,-207,90],
  4:[.04,.65,-18,-49],5:[.12,.76,-27,-38],6:[.29,1,16,-110],7:[.10,.77,32,-38],
  8:[.05,.78,15,-51],9:[.05,.78,15,-51],
};
// Разная частота отсчётов у повторно написанных букв. Общие дуговые координаты
// сохраняют все исходные вершины обеих осей, включая точку над i.
function arcLengths(pts) {
  const values=[0];
  for(let i=3;i<pts.length;i+=3)values.push(values.at(-1)+Math.hypot(pts[i]-pts[i-3],pts[i+1]-pts[i-2]));
  const total=values.at(-1);
  return values.map(x=>total>0?x/total:0);
}
function matchedPoints(pts,lengths,stops) {
  const result=new Float32Array(stops.length*3);
  let i=1;
  for(const [j,t] of stops.entries()) {
    while(i<lengths.length-1 && lengths[i]<t)i++;
    const u=(t-lengths[i-1])/(lengths[i]-lengths[i-1]||1);
    for(let k=0;k<3;k++)result[j*3+k]=blend(pts[(i-1)*3+k],pts[i*3+k],u);
  }
  return result;
}
function formulaLetter(original,current) {
  const ca=arcLengths(current.pts), oa=arcLengths(original.pts);
  const stops=[...new Set([...ca,...oa])].sort((a,b)=>a-b);
  const source=matchedPoints(current.pts,ca,stops), target=matchedPoints(original.pts,oa,stops);
  for(let i=0;i<source.length;i+=3) {
    const x=source[i]; source[i]=-source[i+1]; source[i+1]=x;
  }
  const first=path(current), complete=path(original);
  return (ctx,u)=>{
    if(u===0){ctx.fill(first);return;}
    if(u===1){ctx.scale(logo.scale,logo.scale);ctx.fill(complete);return;}
    ctx.rotate(-Math.PI/2*(1-u));
    const pen={nibAngle:blend(current.nibAngle+Math.PI/2,original.nibAngle,u),
      nibAspect:blend(current.nibAspect,original.nibAspect,u)};
    ctx.fill(path(pen,source.map((v,i)=>blend(v,logo.scale*target[i],u))));
  };
}

// Ластик оставил непрерывное начало t. Возвращаем срезанный участок от ножки к концу
// по его исходной оси, одновременно с превращением красной волны в синий росчерк.
function trimmedLetter(original,current) {
  const pts=original.pts, cut=current.pts, i=cut.length-6;
  let longest=0;
  for(let j=0;j<i;j++)if(j%3!==2&&Math.abs(pts[j])>Math.abs(pts[longest]))longest=j;
  const scale=cut[longest]/pts[longest];
  if(i<3||cut.length>=pts.length||!cut.subarray(0,i+3).every((v,j)=>Math.abs(v-scale*pts[j])<.001))
    throw Error('Ножка t должна быть началом исходного штриха');
  const dx=pts[i+3]-pts[i],dy=pts[i+4]-pts[i+1];
  const last=i/3+((cut[i+3]/scale-pts[i])*dx+(cut[i+4]/scale-pts[i+1])*dy)/(dx*dx+dy*dy);
  const first=path(current), complete=path(original);
  return (ctx,u,time)=>{
    if(u===0){ctx.fill(first);return;}
    const size=blend(scale,logo.scale,u);ctx.scale(size,size);
    const growth=ease(time,.30,.78);
    if(growth===1){ctx.fill(complete);return;}
    const end=blend(last,pts.length/3-1,growth), at=Math.floor(end)*3;
    const visible=new Float32Array(at+6);
    visible.set(pts.subarray(0,at+3));
    for(let k=0;k<3;k++)visible[at+3+k]=blend(pts[at+k],pts[at+3+k],end%1);
    ctx.fill(path(original,visible));
  };
}
function scaledLetter(original,current) {
  const pts=original.pts;
  if(current.pts.length!==pts.length)throw Error('Размер штриха '+original.id);
  let longest=0;
  for(let i=0;i<pts.length;i++)if(i%3!==2&&Math.abs(pts[i])>Math.abs(pts[longest]))longest=i;
  const scale=current.pts[longest]/pts[longest], uniform=pts.every((v,i)=>Math.abs(scale*v-current.pts[i])<.001);
  const canonical=path(original), source=uniform?null:path(current);
  return (ctx,u)=>{
    if(uniform||u===1) {
      const size=blend(scale,logo.scale,u);ctx.scale(size,size);ctx.fill(canonical);
    } else if(u===0)ctx.fill(source);
    else ctx.fill(path(original,current.pts.map((v,i)=>blend(v,logo.scale*pts[i],u))));
  };
}
function prepareLetter(original,current) {
  if(current?.nibAngle===undefined)throw Error('Нет исходного штриха пера '+original.id);
  const local=[5,6,7].includes(original.id)?formulaLetter(original,current):
    original.id===8?trimmedLetter(original,current):scaledLetter(original,current);
  const [start,end,arcX,arcY]=motions[original.id];
  return (ctx,time)=>{
    const u=ease(time,start,end), arc=Math.sin(Math.PI*u);
    ctx.save();
    ctx.translate(blend(current.ox,logo.x+logo.scale*original.ox,u)+arcX*arc,
      blend(current.oy,logo.y+logo.scale*original.oy,u)+arcY*arc);
    ctx.fillStyle=mixColor(current.color,ink,u);
    local(ctx,u,time);ctx.restore();
  };
}

// Конечный отрезок анимации точно совпадает с обратным росчерком буквы t.
function flourish(o) {
  const points=[], distances=[];
  let right=0;
  for(let i=3;i<o.pts.length;i+=3)if(o.pts[i]>o.pts[right])right=i;
  for(let i=o.pts.length-3;i>=right;i-=3) {
    const p=[logo.x+logo.scale*(o.ox+o.pts[i]),logo.y+logo.scale*(o.oy+o.pts[i+1])];
    const prev=points.at(-1);
    distances.push(prev?distances.at(-1)+Math.hypot(p[0]-prev[0],p[1]-prev[1]):0); points.push(p);
  }
  return u=>{
    const d=u*distances.at(-1);
    let i=1;
    while(i<points.length-1&&distances[i]<d)i++;
    const k=(d-distances[i-1])/(distances[i]-distances[i-1]||1);
    return [blend(points[i-1][0],points[i][0],k),blend(points[i-1][1],points[i][1],k)];
  };
}

async function penImage() {
  const icon=readFileSync(new URL('../../assets/icon.svg',import.meta.url),'utf8');
  const metal=icon.match(/<linearGradient id="metal"[^>]*>[\s\S]*?<\/linearGradient>/)?.[0];
  const tip=icon.match(/<g id="nib"[^>]*>([\s\S]*?)<\/g>/)?.[1];
  if(!metal||!tip)throw Error('Перо из значка Phaint');
  const holder='<path d="M-6 55L-5 25Q-5 21 0 21Q5 21 5 25L6 55Z" fill="'+ink+'"/>';
  const outlined=tip.replace('fill="url(#metal)"','fill="url(#metal)" stroke="#77869d" stroke-width="1.1"');
  return loadImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="162" height="312" viewBox="-27 19 54 104"><defs>'+
    metal+'</defs>'+holder+outlined+'</svg>'));
}

export async function ending({work,graphSvg,logoSvg,letterSources,previousMovie,previousFrames,musicOffset,preview}) {
  const doc=await nativeSvgData(graphSvg), title=await nativeSvgData(logoSvg);
  const sine=doc.objects.find(o=>o.shape?.kind==='sine');
  if(!sine||title.objects.length!==9||doc.view.rotSteps!==0||doc.view.scale!==1)throw Error('Исходные рисунки финала');
  const letters=title.objects.map(o=>prepareLetter(o,doc.objects.find(n=>n.id===letterSources[o.id])));
  const tail=flourish(title.objects.find(o=>o.id===8));
  const still=execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-i',previousMovie,
    '-map','0:v:0','-vf','trim=start_frame='+(previousFrames-1),'-frames:v','1','-c:v','png','-f','image2pipe','pipe:1'],{maxBuffer:24*1024*1024});
  const [screen,nib]=await Promise.all([loadImage(still),penImage()]);
  if(screen.width!==1920||screen.height!==1080)throw Error('Последний кадр синусоиды');
  const backdrop=paper(), canvas=createCanvas(1920,1080), ctx=canvas.getContext('2d');
  const bar=4*60*60/123.2;
  let landing=Math.round(Math.round((musicOffset+172)/bar)*bar)-musicOffset;
  if(landing<145)landing=Math.round(Math.round((musicOffset+172)/bar+1)*bar)-musicOffset;
  const frames=landing+123, events=[{at:landing,keys:'logo-dot'}];
  const targets=Array.from({length:241},(_,i)=>tail(i/240));
  function paint(frame) {
    if(frame===0){ctx.drawImage(screen,0,0);return;}
    const time=(frame-30)/(landing-30), morph=ease(time,.025,.79), damping=1-.79*ease(time,.02,.72);
    const wavePoint=(u,end)=>{
      const {amplitude,period,cycles}=sine.shape;
      return [blend(sine.ox+period*cycles*u,end[0],morph),
        blend(sine.oy-amplitude*damping*Math.sin(2*Math.PI*cycles*u),end[1],morph)];
    };
    ctx.drawImage(backdrop,0,0); ctx.save(); ctx.scale(1.5,1.5);
    for(const draw of letters)draw(ctx,time);
    if(time<.84) {
      ctx.save(); ctx.globalAlpha=1-ease(time,.68,.84);
      ctx.strokeStyle=mixColor(sine.color,ink,morph); ctx.lineWidth=blend(sine.pts[2],1.65,morph);
      ctx.lineCap='round'; ctx.lineJoin='round'; ctx.beginPath();
      for(const [i,target] of targets.entries()) {
        const [x,y]=wavePoint(i/240,target);
        if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);
      }
      ctx.stroke(); ctx.restore();
    }
    if(time>0&&time<.94) {
      const tip=1-ease(time,.035,.80), at=wavePoint(tip,tail(tip)), lift=ease(time,.785,.94);
      ctx.save(); ctx.globalAlpha=ease(time,0,.085)*(1-lift);
      ctx.translate(at[0]+12*lift,at[1]-18*lift); ctx.rotate(.40+.13*lift);
      ctx.shadowColor='#303d5759'; ctx.shadowBlur=2+2*lift; ctx.shadowOffsetY=1.5;
      ctx.drawImage(nib,-15,-56.1,30,57.8); ctx.restore();
    }
    const caption=ease(frame,landing-3,landing+25);
    if(caption>0) {
      ctx.globalAlpha=caption; ctx.textAlign='center'; ctx.fillStyle='#465775';
      ctx.font='400 26px "Helvetica Neue", sans-serif';
      ctx.fillText('Physical paint',640,462+4*(1-caption));
    }
    ctx.restore();
    if(frame<30) {
      ctx.save(); ctx.globalAlpha=1-ease(frame,0,30); ctx.drawImage(screen,0,0); ctx.restore();
    }
  }
  const picture=join(work,'picture-5.mp4');
  if(preview) {
    for(const f of [0,30,Math.round(landing*.47),Math.round(landing*.75),landing,frames-1]) {
      paint(f); writeFileSync(join(work,'outro-'+f+'.png'),canvas.toBuffer('image/png'));
    }
  } else await encode(canvas,paint,picture,frames);
  return {picture,frames,events};
}
