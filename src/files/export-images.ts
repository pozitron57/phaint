// Последовательная обработка в Worker. У копий одного растра остаются общие
// пиксели с разрешением, достаточным для самой крупной копии на холсте.
import { t } from '../core/language.ts';
import type { DocumentData } from './codec.ts';
import { base64 } from './binary.ts';
import { exportImageSize, imageMode, matrixScale, MAX_IMAGE_SIDE, VECTOR_QUALITY, vectorOptions, type ImageMode, type VectorQuality } from './export-options.ts';
import { adaptivePng, compactEmbeddedPng, monochromePng, screenshotPng } from './png-compression.ts';
import { imageBytes, MAX_IMAGE_PIXELS, MAX_PHOTOS, type ImageLayers } from './image-layers.ts';
import { screenshotRegions, type PhotoRegion } from './photo-regions.ts';

interface Size {width:number;height:number}
interface Source extends Size {source:string;layers?:ImageLayers}
const png=(bytes:Uint8Array)=>'data:image/png;base64,'+base64(bytes);
const url=async(blob:Blob)=>'data:'+blob.type+';base64,'+base64(new Uint8Array(await blob.arrayBuffer()));
const fits=(size:Size)=>size.width<=MAX_IMAGE_SIDE&&size.height<=MAX_IMAGE_SIDE&&size.width*size.height<=MAX_IMAGE_PIXELS;

async function lossless(source:string):Promise<string> {
  if(!source.startsWith('data:image/png;base64,')||source.length<10000||source.length>12*1024*1024)return source;
  try{
    const original=imageBytes(source),packed=await compactEmbeddedPng(original);
    if(packed.length<original.length)return png(packed);
  }catch{ /* Неподдерживаемый PNG сохраняем в исходном виде. */ }
  return source;
}

function draw(canvas:OffscreenCanvas,bitmap:ImageBitmap,size:Size):Uint8ClampedArray {
  const {width,height}=size;
  if(canvas.width!==width)canvas.width=width;
  if(canvas.height!==height)canvas.height=height;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw new Error(t('error.exportImage'));
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(bitmap,0,0,width,height);
  return ctx.getImageData(0,0,width,height).data;
}

/** Меняем только копию RGBA для палитры. На исходном Canvas остаются фото.
 * Если фон слишком сложен, весь скриншот можно обработать прежним способом. */
async function splitScreenshot(canvas:OffscreenCanvas,pixels:Uint8ClampedArray,regions:PhotoRegion[],quality:number,autoSize:boolean):Promise<ImageLayers|undefined> {
  const {width,height}=canvas;
  for(const p of regions){
    for(let y=p.y;y<p.y+p.height;y++){
      const at=(y*width+p.x)*4;
      pixels.fill(255,at,at+4*p.width);
    }
  }
  const background=adaptivePng(pixels,width,height,quality);
  if(!background)return;
  // При 80 % в «Авто» у фото 75 % исходного размера и качество JPEG 85 %.
  // Ручная длинная сторона уже учтена при подготовке общего растра.
  const scale=autoSize?Math.max(.5,1-(100-quality)/80):1;
  const photos:ImageLayers['photos']=[];
  for(const r of regions){
    const w=Math.max(1,Math.round(r.width*scale)),h=Math.max(1,Math.round(r.height*scale));
    const photo=new OffscreenCanvas(w,h);
    try{
      const ctx=photo.getContext('2d');
      if(!ctx)throw new Error(t('error.exportImage'));
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(canvas,r.x,r.y,r.width,r.height,0,0,w,h);
      const blob=await photo.convertToBlob({type:'image/jpeg',quality:Math.min(.99,(quality+5)/100)});
      if(blob.type!=='image/jpeg')return;
      photos.push({...r,source:await url(blob)});
    }finally{photo.width=photo.height=1;}
  }
  return {width,height,background:png(background),photos};
}

async function compressImage(input:Source,preset:VectorQuality,quality:number,mode:ImageMode,maxSide?:number):Promise<void> {
  const {source}=input;
  if(mode==='original'||mode!=='mono'&&quality===100&&(maxSide===0||maxSide===undefined&&preset==='maximum')){
    input.source=await lossless(source);return;
  }
  const type=/^data:(image\/(?:png|jpeg|webp));base64,/i.exec(source)?.[1];
  if(!type)throw new Error(t('error.embeddedImage'));
  const original=new Blob([imageBytes(source)],{type}),bitmap=await createImageBitmap(original);
  const canvas=new OffscreenCanvas(1,1);
  try{
    const bounded=exportImageSize(bitmap.width,bitmap.height,input.width,input.height,preset,maxSide);
    const adaptive=mode==='hybrid'||mode==='palette';
    // Определяем тип до автоматического уменьшения, иначе первыми размываются
    // индексы формул. Явный предел имеет приоритет и для текста, и для фото.
    const full=maxSide===undefined&&mode!=='standard'&&fits(bitmap);
    let size=full?bitmap:bounded;
    if(!fits(size)){
      if(mode!=='mono')return;
      size=exportImageSize(bitmap.width,bitmap.height,input.width,input.height,preset,MAX_IMAGE_SIDE);
    }
    let pixels=draw(canvas,bitmap,size);
    if(mode==='mono'){
      input.source=png(monochromePng(pixels,size.width,size.height));return;
    }
    const regions=adaptive?screenshotRegions(pixels,size.width,size.height):undefined;
    if(!regions&&full&&(bounded.width!==size.width||bounded.height!==size.height)){
      size=bounded;
      pixels=draw(canvas,bitmap,size);
    }
    const {width,height}=size;
    const resized=width!==bitmap.width||height!==bitmap.height;
    if(!resized&&quality===100){input.source=await lossless(source);return;}
    const force=!!maxSide&&resized;
    if(quality<100&&mode==='hybrid'&&regions?.length&&regions.length<=MAX_PHOTOS){
      const layers=await splitScreenshot(canvas,pixels,regions,quality,maxSide===undefined);
      if(layers){
        const length=layers.photos.reduce((n,p)=>n+p.source.length+128,layers.background.length+180);
        if(force||length<source.length)input.layers=layers;
        return;
      }
      // Не отдаём вариант со стёртыми прямоугольниками при отказе палитры.
      pixels=canvas.getContext('2d')!.getImageData(0,0,width,height).data;
    }
    if(regions){
      const indexed=adaptivePng(pixels,width,height,quality);
      if(indexed&&(force||indexed.length<original.size))input.source=png(indexed);
      else if(!indexed&&resized){
        const encoded=await canvas.convertToBlob({type:'image/png'});
        if(force||encoded.size<original.size)input.source=await url(encoded);
      }
      return;
    }
    const indexed=screenshotPng(pixels,width,height,quality);
    let encoded=await canvas.convertToBlob({type:'image/png'});
    if(quality<100){
      let opaque=true;for(let i=3;i<pixels.length;i+=4)if(pixels[i]!==255){opaque=false;break;}
      if(opaque){
        const jpeg=await canvas.convertToBlob({type:'image/jpeg',quality:quality/100});
        if(jpeg.size<encoded.size)encoded=jpeg;
      }
    }
    if(indexed&&indexed.length<encoded.size){
      if(force||indexed.length<original.size)input.source=png(indexed);
    }else if(force||encoded.size<original.size)input.source=await url(encoded);
  }finally{bitmap.close();canvas.width=canvas.height=1;}
}

export async function prepareExportImages(data:DocumentData):Promise<DocumentData> {
  const options=data.exportOptions,preset=vectorOptions(options).quality;
  const quality=options?.imageQuality??Math.round(VECTOR_QUALITY[preset].jpeg*100);
  const sources=new Map<string,Source>();
  for(const o of data.objects)if(o.kind==='image'&&!o.pdfPage){
    const zoom=matrixScale(o.matrix),size=sources.get(o.source)??{width:0,height:0,source:o.source};
    size.width=Math.max(size.width,o.width*zoom);size.height=Math.max(size.height,o.height*zoom);
    sources.set(o.source,size);
  }
  if(!sources.size)return data;
  for(const input of sources.values())await compressImage(input,preset,quality,imageMode(options?.imageMode),options?.imageMaxSide);
  const imageLayers=new Map<number,ImageLayers>();
  const objects=data.objects.map(o=>{
    if(o.kind!=='image'||o.pdfPage)return o;
    const item=sources.get(o.source)!;
    if(item.layers)imageLayers.set(o.id,item.layers);
    return item.source===o.source?o:{...o,source:item.source};
  });
  return {...data,objects,imageLayers};
}
