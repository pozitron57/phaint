// Для PNG и JPG кодируем выборку в настоящем разрешении вывода.
// Миниатюра всего листа дала бы другую толщину линий и читаемость текста.
import { drawObj, setPreviewBitmap } from '../view/draw.ts';
import { exportSize, type DocumentData } from './codec.ts';
import type { ExportChoice } from './export.ts';
import { rasterSize } from './export-options.ts';
import { recompressPng } from './png-compression.ts';

const PIXELS=2_000_000;

function strips(data:DocumentData,choice:ExportChoice){
  const grid={...data.grid,save:choice.includeGrid};
  const bounds=exportSize({...data,grid});
  const {width,height}=rasterSize(bounds.width,bounds.height,choice[choice.format==='jpg'?'jpg':'png'].width);
  const count=width*height<=PIXELS?1:Math.min(32,Math.floor(PIXELS/width/16));
  const rows=count===1?height:16*Math.floor(PIXELS/width/count/16);
  const canvas=new OffscreenCanvas(width,rows*count);
  const ctx=canvas.getContext('2d')!;
  ctx.imageSmoothingQuality='medium';
  ctx.fillStyle='#fff';ctx.fillRect(0,0,width,canvas.height);
  const scale=Math.min(width/bounds.width,height/bounds.height);
  const dx=(width-bounds.width*scale)/2-bounds.x*scale,dy=(height-bounds.height*scale)/2-bounds.y*scale;
  const matrix={a:scale,b:0,c:0,d:scale,e:0,f:0};
  for(let i=0;i<count;i++){
    const top=Math.round((i+.5)*height/count-rows/2),y=rows*i;
    const min=(top-dy)/scale,max=(top+rows-dy)/scale;
    ctx.save();ctx.beginPath();ctx.rect(0,y,width,rows);ctx.clip();
    if(grid.save&&grid.step*scale>=1){
      ctx.setTransform(scale,0,0,scale,dx,dy+y-top);
      ctx.strokeStyle='#c9d5e6';ctx.lineWidth=.5;ctx.beginPath();
      for(let x=bounds.x;x<=bounds.x+bounds.width;x+=grid.step){ctx.moveTo(x,min);ctx.lineTo(x,max);}
      for(let v=Math.ceil(min/grid.step)*grid.step;v<=max;v+=grid.step){ctx.moveTo(bounds.x,v);ctx.lineTo(bounds.x+bounds.width,v);}
      ctx.stroke();
      ctx.strokeStyle='#9eafc9';ctx.lineWidth=1.5;ctx.strokeRect(bounds.x,bounds.y,bounds.width,bounds.height);
    }
    for(const o of data.objects){
      if(o.bbox.maxY>=min&&o.bbox.minY<=max)drawObj(ctx,o,matrix,dx,dy+y-top);
    }
    ctx.restore();
  }
  return {canvas,ratio:height/canvas.height};
}

export function rasterEstimator(data:DocumentData){
  data={...data,objects:[...data.objects].sort((a,b)=>a.z-b.z)};
  let key='',sample:ReturnType<typeof strips>|undefined,png:Uint8Array|undefined;
  function setBitmaps(bitmaps:Map<number,ImageBitmap>){
    for(const o of data.objects){
      const bitmap=bitmaps.get(o.id);
      if(bitmap&&(o.kind==='svg'||o.kind==='image'))setPreviewBitmap(o,bitmap);
    }
  }
  async function estimate(choice:ExportChoice){
    const jpg=choice.format==='jpg',width=jpg?choice.jpg.width:choice.png.width;
    const next=width+'/'+choice.includeGrid;
    if(!sample||key!==next){
      if(sample)sample.canvas.width=sample.canvas.height=1;
      sample=strips(data,choice);png=undefined;
      key=next;
    }
    const {canvas,ratio}=sample;
    if(jpg){
      const blob=await canvas.convertToBlob({type:'image/jpeg',quality:choice.jpg.quality/100});
      // Заголовок JPEG не повторяется в каждой полосе.
      return Math.round(blob.size+Math.max(0,blob.size-620)*(ratio-1));
    }
    png??=new Uint8Array(await (await canvas.convertToBlob({type:'image/png'})).arrayBuffer());
    return Math.round(recompressPng(png,choice.png.compression).length*ratio);
  }
  return {setBitmaps,estimate};
}
