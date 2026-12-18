// Показываем фрагмент схемы, но предел длинной стороны применяем ко всему
// снимку задачи. Образец проходит тот же путь, что вставленная картинка.
import { makeImage } from '../core/types.ts';
import type { DocumentData } from './codec.ts';
import type { VectorOptions } from './export-options.ts';
import { DocumentWorker } from './worker-client.ts';

const x=1094,y=119,width=484,height=260;

async function sample(before:HTMLCanvasElement):Promise<DocumentData> {
  const img=new Image();
  img.src='./export-circuit.png';
  await img.decode();
  before.getContext('2d')!.drawImage(img,x,y,width,height,0,0,width,height);
  const canvas=document.createElement('canvas');
  canvas.width=img.naturalWidth;
  canvas.height=img.naturalHeight;
  canvas.getContext('2d')!.drawImage(img,0,0);
  return {
    objects:[makeImage(1,1,0,0,canvas.width,canvas.height,canvas.toDataURL())],
    grid:{enabled:false,step:30,save:false},view:{x:0,y:0,scale:1,rotSteps:0},
    exportBounds:{minX:x,minY:y,maxX:x+width,maxY:y+height},
  };
}

export function imagePreview(before:HTMLCanvasElement,after:HTMLCanvasElement,signal:AbortSignal) {
  before.width=after.width=width;
  before.height=after.height=height;
  const worker=new DocumentWorker();
  signal.addEventListener('abort',()=>worker.dispose(),{once:true});
  let source:Promise<DocumentData>|undefined;
  let latest:VectorOptions|undefined, busy=false;
  async function render(options:VectorOptions) {
    busy=true;
    after.setAttribute('aria-busy','true');
    try{
      const data=await (source??=sample(before));
      if(signal.aborted||options!==latest)return;
      const ctx=after.getContext('2d')!;
      if(options.imageMode==='original'){
        ctx.drawImage(before,0,0);
      }else{
        const svg=await worker.run<string>('visual',{...data,exportOptions:{...options,editable:false}},signal);
        if(options!==latest)return;
        const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
        try{
          const img=new Image();
          img.src=url;
          await img.decode();
          if(!signal.aborted&&options===latest)ctx.drawImage(img,0,0,width,height);
        }finally{URL.revokeObjectURL(url);}
      }
      after.hidden=false;
    }catch{
      // Если образец недоступен, оставляем рабочими настройки и сам экспорт.
      if(!signal.aborted)after.hidden=true;
    }finally{
      busy=false;
      if(!signal.aborted&&latest!==options&&latest)void render(latest);
      else after.removeAttribute('aria-busy');
    }
  }
  // При быстром движении бегунка пропускаем промежуточные значения.
  return ({imageMode,imageMaxSide,imageQuality}:VectorOptions)=>{
    if(latest&&latest.imageMode===imageMode&&latest.imageMaxSide===imageMaxSide&&latest.imageQuality===imageQuality)return;
    latest={quality:'maximum',imageMode,imageMaxSide,imageQuality};
    if(!busy)void render(latest);
  };
}
