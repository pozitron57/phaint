// Общий путь SVG для записи, буфера и экспорта. SVGO получает только обычные контуры.
import { encodeSvg, svgArtwork, type DocumentData } from './codec.ts';
import { prepareExportImages } from './export-images.ts';
import { vectorOptions } from './export-options.ts';
import { utf8Size, type SvgResult } from './file-stats.ts';
import { isPdfPage } from '../core/types.ts';

export async function serializeSvg(data:DocumentData,editable:boolean):Promise<SvgResult> {
  // editable обозначает запись SVG-файла, даже если флажок metadata затем снят.
  // Растровый экспорт/печать используют visual и сохраняют свой путь подготовки.
  if(editable&&data.pdf&&data.objects.some(o=>isPdfPage(o)&&o.kind==='image'))data=(await import('./pdf-svg.ts')).pdfVectorPages(data);
  const options=data.exportOptions,minify=options?.svgo===true,precision=vectorOptions(options).precision;
  if(options)data=await prepareExportImages(data);
  if(!minify&&(!editable||options?.editable!==false))return {text:await encodeSvg(data,editable,precision)};
  const {head,grid,body}=await svgArtwork(data,precision),artwork=head+body;
  // Только наш корневой <svg>. SVGO может свернуть пустой рисунок в <svg/>.
  // Первым слоем остаётся исходный pattern с рамкой, поверх него рисуются штрихи.
  const finish=(svg:string)=>svg.replace(/<svg\b([^>]*?)(\/?)>/,(_,attrs:string,closed:string)=>
    `<svg${attrs} data-phaint-step="${data.grid.step}">${grid}${closed?'</svg>':''}`);
  if(!minify)return {text:finish(artwork)};
  try{
    const {optimizeSvg}=await import('./svg-optimize.ts');
    return optimizeSvg(artwork,precision,vectorOptions(options).tolerance>0,finish);
  }catch(e){
    const text=finish(artwork);
    return {text,processing:{name:'SVGO',before:utf8Size(text),after:null,used:false,error:e instanceof Error?e.message:String(e)}};
  }
}
