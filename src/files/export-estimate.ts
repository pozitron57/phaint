// Общий размер файла в нижней части диалога. Пока движется бегунок,
// в работе один вариант, в очереди только последнее положение.
import { t } from '../core/language.ts';
import { h } from '../ui/dom.ts';
import type { DocumentData } from './codec.ts';
import type { ExportChoice } from './export.ts';
import { exportHasGrid } from './export-options.ts';
import { compactBytes, formatFileBytes } from './file-stats.ts';
import { imagePixelSize, previewBitmap } from '../view/draw.ts';
import { DocumentWorker } from './worker-client.ts';

export interface OriginalSize {name:string;bytes:number}

// Передаём миниатюры только при первом выборе PNG/JPG. Общий предел
// не зависит от числа страниц PDF и размеров вложенных скриншотов.
async function bitmaps(data:DocumentData,worker:DocumentWorker,signal:AbortSignal){
  const pictures=data.objects.filter(o=>o.kind==='image'||o.kind==='svg');
  if(!pictures.length)return;
  const area=pictures.reduce((sum,o)=>{
    const size=imagePixelSize(o);
    return sum+(size?size.width*size.height:0);
  },0);
  const scale=Math.min(1,Math.sqrt(12_000_000/area));
  const assets=new Map<number,ImageBitmap>();
  try{
    for(const o of pictures){
      signal.throwIfAborted();
      const bitmap=await previewBitmap(o,scale);
      if(bitmap)assets.set(o.id,bitmap);
    }
    await worker.run('estimate-bitmaps',assets,signal);
  }finally{for(const bitmap of assets.values())bitmap.close();}
}

export function exportEstimate(data:DocumentData,draft:ExportChoice,pdfPages:number,original:OriginalSize|undefined,signal:AbortSignal){
  const source=h('span',{class:'export-source',title:original?original.name+' · '+formatFileBytes(original.bytes):t('export.sourceHint')});
  const result=h('strong',{class:'export-result',title:t('export.estimateHint')});
  const summary=h('output',{class:'export-estimate','aria-live':'polite'},source,h('span',{'aria-hidden':'true'},'→'),result);
  const worker=new DocumentWorker(undefined,true);
  let ready=false,imagesReady=false;
  const showOriginal=(bytes:number)=>{
    source.textContent=(original?t('export.before')+' ':'Phaint ≈ ')+compactBytes(bytes);
    source.dataset.bytes=String(bytes);
  };
  if(original)showOriginal(original.bytes);
  else source.textContent='Phaint …';

  let timer=0,running=false,revision=0,format='',lastKey='';
  signal.addEventListener('abort',()=>{clearTimeout(timer);worker.dispose();},{once:true});

  async function run(){
    timer=0;running=true;
    const choice=structuredClone(draft),version=revision,label=format;
    choice.includeGrid=exportHasGrid(choice,data.grid.enabled,pdfPages);
    try{
      const vector=choice.format==='svg'||choice.format==='pdf';
      if(!ready){
        await worker.run('estimate-start',data,signal);
        ready=true;
        if(!original){
          source.setAttribute('aria-busy','true');
          void worker.run<number>('estimate-original',null,signal).then(showOriginal,()=>{source.textContent='Phaint —';})
            .finally(()=>source.removeAttribute('aria-busy'));
        }
      }
      if(label!==format)return;
      if(!vector&&!imagesReady){
        await bitmaps(data,worker,signal);
        imagesReady=true;
      }
      const bytes=await worker.run<number>(vector?'estimate-vector':'estimate-raster',choice,signal);
      // Во время непрерывного движения даём промежуточную оценку только
      // для того же формата. Последнее положение пересчитываем обязательно.
      if(signal.aborted||label!==format)return;
      result.textContent=label+' ≈ '+compactBytes(bytes);
      result.dataset.bytes=String(bytes);
    }catch{
      if(!ready&&!original)source.textContent='Phaint —';
      if(!signal.aborted&&version===revision){result.textContent=label+' —';delete result.dataset.bytes;}
    }finally{
      running=false;
      if(!signal.aborted&&version!==revision)timer=window.setTimeout(run,16);
      else summary.removeAttribute('aria-busy');
    }
  }

  function estimate(){
    if(signal.aborted)return;
    const f=draft.format;
    const key=JSON.stringify([f,draft[f],draft.includeGrid,draft.svgVersion,draft.svgWhiteBackground]);
    if(lastKey===key)return;
    lastKey=key;revision++;
    const label=f==='svg'&&draft.svg.gzip?'SVGZ':f.toUpperCase();
    if(label!==format){
      format=label;result.textContent=format+' …';delete result.dataset.bytes;
    }
    summary.setAttribute('aria-busy','true');
    if(!timer&&!running)timer=window.setTimeout(run,65);
  }
  return {summary,estimate};
}
