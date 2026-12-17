// Последовательная обработка в Worker. У копий одного растра остаются общие
// пиксели с разрешением, достаточным для самой крупной копии на холсте.
import { t } from '../core/language.ts';
import type { DocumentData } from './codec.ts';
import { base64 } from './binary.ts';
import { exportImageSize, matrixScale, MAX_IMAGE_SIDE, VECTOR_QUALITY, vectorOptions, type VectorQuality } from './export-options.ts';
import { compactEmbeddedPng, screenshotPng } from './png-compression.ts';

function imageBytes(source:string):Uint8Array<ArrayBuffer> {
  const raw=atob(source.slice(source.indexOf(',')+1)),bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  return bytes;
}

async function lossless(source:string):Promise<string> {
  if(!source.startsWith('data:image/png;base64,')||source.length<10000||source.length>12*1024*1024)return source;
  try{
    const original=imageBytes(source),packed=await compactEmbeddedPng(original);
    if(packed.length<original.length)return 'data:image/png;base64,'+base64(packed);
  }catch{ /* Неподдерживаемый PNG сохраняем в исходном виде. */ }
  return source;
}

async function compressImage(source:string,world:{width:number;height:number},preset:VectorQuality,quality:number,maxSide?:number):Promise<string> {
  if(quality===100&&(maxSide===0||maxSide===undefined&&preset==='maximum'))return lossless(source);
  const type=/^data:(image\/(?:png|jpeg|webp));base64,/i.exec(source)?.[1];
  if(!type)throw new Error(t('error.embeddedImage'));
  const original=new Blob([imageBytes(source)],{type}),bitmap=await createImageBitmap(original);
  let canvas:OffscreenCanvas|undefined;
  try{
    const {width,height}=exportImageSize(bitmap.width,bitmap.height,world.width,world.height,preset,maxSide);
    const resized=width!==bitmap.width||height!==bitmap.height;
    if(!resized&&quality===100)return lossless(source);
    if(width>MAX_IMAGE_SIDE||height>MAX_IMAGE_SIDE||width*height>16000000)return source;
    canvas=new OffscreenCanvas(width,height);
    const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw new Error(t('error.exportImage'));
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(bitmap,0,0,width,height);
    const pixels=ctx.getImageData(0,0,width,height).data;
    const indexed=screenshotPng(pixels,width,height,quality);
    let encoded=await canvas.convertToBlob({type:'image/png'});
    if(quality<100){
      let opaque=true;for(let i=3;i<pixels.length;i+=4)if(pixels[i]!==255){opaque=false;break;}
      if(opaque){
        const jpeg=await canvas.convertToBlob({type:'image/jpeg',quality:quality/100});
        if(jpeg.size<encoded.size)encoded=jpeg;
      }
    }
    const palette=indexed&&indexed.length<encoded.size;
    // Явный предел в пикселях важнее размера файла. В «Авто» можно оставить
    // оригинал, если он меньше даже после уменьшения.
    if(!(maxSide&&resized)&&(palette?indexed.length:encoded.size)>=original.size)return source;
    return palette?'data:image/png;base64,'+base64(indexed)
      :`data:${encoded.type};base64,${base64(new Uint8Array(await encoded.arrayBuffer()))}`;
  }finally{bitmap.close();if(canvas)canvas.width=canvas.height=1;}
}

export async function prepareExportImages(data:DocumentData):Promise<DocumentData> {
  const options=data.exportOptions,preset=vectorOptions(options).quality;
  const quality=options?.imageQuality??Math.round(VECTOR_QUALITY[preset].jpeg*100);
  const sources=new Map<string,{width:number;height:number;source:string}>();
  for(const o of data.objects)if(o.kind==='image'&&!o.pdfPage){
    const zoom=matrixScale(o.matrix),size=sources.get(o.source)??{width:0,height:0,source:o.source};
    size.width=Math.max(size.width,o.width*zoom);size.height=Math.max(size.height,o.height*zoom);
    sources.set(o.source,size);
  }
  if(!sources.size)return data;
  for(const size of sources.values())size.source=await compressImage(size.source,size,preset,quality,options?.imageMaxSide);
  return {...data,objects:data.objects.map(o=>o.kind==='image'&&!o.pdfPage?{...o,source:sources.get(o.source)!.source}:o)};
}
