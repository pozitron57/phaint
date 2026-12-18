// PDF.js загружается только при работе с PDF. Исходные байты не меняются;
// растровые изображения нужны для холста/SVG, экспорт PDF использует оригинал.
import { t } from '../core/language.ts';
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import type { DocumentData } from './codec.ts';
import type { PdfSource } from './pdf-types.ts';
import type { GridSettings } from '../core/settings.ts';
import { makeImage, isPdfPage, type ImageObj } from '../core/types.ts';
import { importFit } from './import-fit.ts';
import { transformObject } from '../core/transform.ts';
import { matrixScale } from './export-options.ts';
import { base64, fromBase64 } from './binary.ts';
import { abortable, cancellationPoint, checkCancelled } from '../core/cancel.ts';

const resource=(name:string)=>new URL(`./pdfjs/${name}`,import.meta.url).href;
GlobalWorkerOptions.workerSrc=resource('pdf.worker.mjs');

export async function loadPdf(source:PdfSource,signal?:AbortSignal):Promise<PDFDocumentProxy> {
  checkCancelled(signal);
  const task=getDocument({data:fromBase64(source.data),disableWorkerRendering:true,
    cMapUrl:resource('cmaps/'),cMapPacked:true,standardFontDataUrl:resource('standard_fonts/'),wasmUrl:resource('wasm/'),iccUrl:resource('iccs/'),
  });
  const abort=()=>{void task.destroy().catch(()=>undefined);};
  signal?.addEventListener('abort',abort,{once:true});
  try{return await abortable(task.promise,signal);}
  finally{signal?.removeEventListener('abort',abort);}
}
export async function renderPage(pdf:PDFDocumentProxy,index:number,density:number,pause=()=>false,signal?:AbortSignal):Promise<HTMLCanvasElement> {
  checkCancelled(signal);
  const page=await abortable(pdf.getPage(index+1),signal),viewport=page.getViewport({scale:4/3*density});
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height));
  const task=page.render({canvas,viewport,background:'white'});
  const abort=()=>task.cancel();signal?.addEventListener('abort',abort,{once:true});
  task.onContinue=(continueRender:()=>void)=>{const resume=()=>{if(signal?.aborted)return;if(pause())setTimeout(resume,100);else continueRender();};resume();};
  try{await abortable(task.promise,signal);return canvas;}catch(error){canvas.width=canvas.height=1;throw error;}finally{signal?.removeEventListener('abort',abort);page.cleanup();}
}
/** До показа документа проверяем ссылки по исходному PDF. Миниатюры первого
 * кадра занимают до 16 Мп вместе и до 1 Мп на страницу. При копировании страницы
 * рендерим её один раз. Для видимых страниц PdfView отдельно уточнит чёткость. */
async function previews(pdf:PDFDocumentProxy,progress:(text:string)=>void,signal?:AbortSignal,indices?:Set<number>) {
  if(pdf.numPages>500)throw new Error(t('error.pdfPageLimit'));
  const pages=[];
  for(const index of indices??Array.from({length:pdf.numPages},(_,i)=>i)){
    if(index>=pdf.numPages)throw new Error(t('error.pdfMissingPage'));
    await cancellationPoint(signal);
    const page=await abortable(pdf.getPage(index+1),signal),v=page.getViewport({scale:4/3});
    if(![v.width,v.height].every(n=>Number.isFinite(n)&&n>0&&n<1e7))throw new Error(t('error.pdfPageSize'));
    pages.push({index,v,source:''});
  }
  if(!pages.length)throw new Error(t('error.pdfEmpty'));
  const density=Math.min(1,Math.sqrt(16000000/pages.reduce((sum,{v})=>sum+v.width*v.height,0)));
  for(const [i,page] of pages.entries()){
    await cancellationPoint(signal);
    progress(t('pdf.openProgress',{page:i+1,total:pages.length}));
    const {index,v}=page;
    const canvas=await renderPage(pdf,index,Math.min(density,Math.sqrt(1000000/(v.width*v.height))),undefined,signal);
    try{page.source=canvas.toDataURL('image/png');}
    finally{canvas.width=canvas.height=1;}
  }
  return pages;
}

export async function restorePdfThumbnails(data:DocumentData,progress:(text:string)=>void,signal?:AbortSignal):Promise<void> {
  const indices=new Set<number>();
  for(const o of data.objects)if(o.kind==='image'&&o.pdfPage&&!o.source)indices.add(o.pdfPage.index);
  if(!data.pdf||!indices.size)return;
  const pdf=await loadPdf(data.pdf,signal);
  try{
    const pages=await previews(pdf,progress,signal,indices);
    const sources=new Map(pages.map(page=>[page.index,page]));
    data.objects=data.objects.map(o=>{
      if(o.kind!=='image'||!o.pdfPage||o.source)return o;
      const {v,source}=sources.get(o.pdfPage.index)!;
      if(Math.abs(o.width-v.width)>.001||Math.abs(o.height-v.height)>.001)throw new Error(t('error.pdfPageSize'));
      return {...o,source};
    });
  }finally{await pdf.loadingTask.destroy();}
}

export async function openPdf(bytes:Uint8Array,name:string,grid:GridSettings,screenWidth:number,screenHeight:number,progress:(text:string)=>void,signal?:AbortSignal):Promise<DocumentData> {
  const source={data:base64(bytes),name},pdf=await loadPdf(source,signal);
  try{
    const pages=await previews(pdf,progress,signal);
    const {scale,view}=importFit(Math.max(...pages.map(({v})=>v.width)),screenWidth,screenHeight);
    const objects=[];let y=0;
    for(const {index:i,v,source:preview} of pages){
      const [a,b,c,d,e,f]=v.transform;
      const image={...makeImage(i+1,i+1,0,0,v.width,v.height,preview),pdfPage:{index:i,transform:{a,b,c,d,e,f}}};
      objects.push(transformObject(image,{a:scale,b:0,c:0,d:scale,e:0,f:y},false));
      y+=v.height*scale+48;
    }
    return {objects,pdf:source,grid:{...grid},baseScale:1,view};
  }finally{await pdf.loadingTask.destroy();}
}

/** Для растрового экспорта выбираем чёткость подложек под требуемое разрешение. */
export async function pdfExportImages(data:DocumentData,density:number,signal?:AbortSignal):Promise<DocumentData> {
  if(!data.pdf)return data;
  const pages=data.objects.filter(isPdfPage);
  if(!pages.length)return data;
  const pdf=await loadPdf(data.pdf,signal),copies=new Map<number,ImageObj>();
  const budget=Math.sqrt(32000000/pages.reduce((sum,p)=>sum+p.width*p.height*matrixScale(p.matrix)**2,0));
  try{
    for(const p of pages){await cancellationPoint(signal);const c=await renderPage(pdf,p.pdfPage.index,Math.min(Math.min(density,budget)*matrixScale(p.matrix),Math.sqrt(8000000/(p.width*p.height))),undefined,signal);copies.set(p.id,{...p,kind:'image',source:c.toDataURL('image/png')});c.width=c.height=1;}
    return {...data,objects:data.objects.map(o=>copies.get(o.id)??o)};
  }finally{await pdf.loadingTask.destroy();}
}
