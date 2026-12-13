// Разобранные страницы хранят обычные объекты холста и отдельные рамки бумаги для экспорта.
import { cancellationPoint } from '../core/cancel.ts';
import { t } from '../core/language.ts';
import type { GridSettings } from '../core/settings.ts';
import { transformObject } from '../core/transform.ts';
import { makeSvg, type Obj } from '../core/types.ts';
import type { DocumentData } from './codec.ts';
import { importFit } from './import-fit.ts';
import type { PdfArtwork } from './pdf-svg.ts';
import type { PdfPaper } from './pdf-types.ts';
import type { FileProcessing } from './processing.ts';
import { sanitizeSvg } from './svg-import.ts';
import { svgParts } from './svg-parts.ts';

export async function openPdfObjects(bytes:Uint8Array,grid:GridSettings,w:number,h:number,op:FileProcessing):Promise<DocumentData> {
  const pages=await op.worker.run<PdfArtwork[]>('pdf-pages',bytes,op.signal);
  const {scale,view}=importFit(Math.max(...pages.map(p=>p.width)),w,h);
  const objects:Obj[]=[],pdfPaper:PdfPaper[]=[];
  let y=0;
  for(const [index,page] of pages.entries()){
    op.update(t('pdf.openProgress',{page:index+1,total:pages.length}));
    await cancellationPoint(op.signal);
    const {root,source}=sanitizeSvg(page.svg);
    const parts=await svgParts(root,0,0,op.signal,true)??[makeSvg(1,1,0,0,page.width,page.height,source)];
    for(const part of parts){
      if(objects.length>=500000)throw new Error(t('error.objectList'));
      const id=objects.length+1;
      objects.push({...transformObject(part,{a:scale,b:0,c:0,d:scale,e:0,f:y},false),id,z:id});
    }
    const area={minX:0,minY:y,maxX:page.width*scale,maxY:y+page.height*scale};
    pdfPaper.push({width:page.width,height:page.height,area});
    y=area.maxY+48;
  }
  return {objects,pdfPaper,grid:{...grid},baseScale:1,view};
}
