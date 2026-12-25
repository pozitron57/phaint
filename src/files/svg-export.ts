// Общий путь SVG для записи, буфера и экспорта. SVGO получает только обычные контуры.
import { encodeSvg, svgArtwork, type DocumentData } from './codec.ts';
import { prepareExportImages } from './export-images.ts';
import { prepareInk } from './ink-parallel.ts';
import type { IndexedInk } from './ink-cache.ts';
import { vectorOptions } from './export-options.ts';
import { utf8Size, type SvgResult } from './file-stats.ts';
import { isPdfPage } from '../core/types.ts';
import { DEFAULT_SVG_VERSION, pdfPageSvgVersion, SVG11_VERSION } from './svg-version.ts';

export async function serializeSvg(data:DocumentData,editable:boolean,ink?:IndexedInk):Promise<SvgResult> {
  // editable обозначает запись SVG-файла. Cmd+E отдельно отключает metadata.
  // Растровый экспорт/печать используют visual и сохраняют свой путь подготовки.
  if(editable&&data.pdf&&data.objects.some(o=>isPdfPage(o)&&o.kind==='image'))data=(await import('./pdf-svg.ts')).pdfVectorPages(data);
  if(editable&&data.pdf&&data.standalonePages){
    // Копирование одной страницы не вкладывает в буфер или SVG исходник со всеми страницами.
    const version=data.svgVersion??DEFAULT_SVG_VERSION;
    data={...data,pdf:undefined,objects:data.objects.map(o=>isPdfPage(o)
      ?{...o,pdfPage:undefined,source:o.kind==='svg'?pdfPageSvgVersion(o.source,version):o.source}:o)};
  }
  const options=data.exportOptions,minify=options?.svgo===true,{precision,tolerance}=vectorOptions(options);
  const [prepared,paths]=await Promise.all([options||editable?prepareExportImages(data):data,prepareInk(data,ink)]);
  if(!minify&&(!editable||options?.editable!==false))return {text:await encodeSvg(prepared,editable,precision,paths)};
  const {head,underlay,body,prefix}=await svgArtwork(prepared,precision,minify?'svgo':'export',paths),artwork=head+body;
  // Временные id нужны SVGO для выбора внешних путей. Сравниваем и отдаём
  // исходный вариант без них. Префикс заранее выбран вне вложенных SVG.
  const temporaryId=new RegExp(`<path id="${prefix}[0-9]+" d=`,'g');
  // Только наш корневой <svg>. SVGO может свернуть пустой рисунок в <svg/>.
  // Белый фон и сетка добавляются под рисунок после оптимизации.
  const finish=(svg:string)=>(minify&&svg===artwork?svg.replace(temporaryId,'<path d='):svg).replace(/<svg\b([^>]*?)(\/?)>/,(_,attrs:string,closed:string)=>{
    // SVGO удаляет version="1.1" как значение по умолчанию.
    const version=data.svgVersion!=='2.0'&&!attrs.includes(SVG11_VERSION)?SVG11_VERSION:'';
    return `<svg${attrs}${version} data-phaint-step="${data.grid.step}">${underlay}${closed?'</svg>':''}`;
  });
  if(!minify)return {text:finish(artwork)};
  try{
    const {optimizeSvg}=await import('./svg-optimize.ts');
    // У масок, обрезки и путей внутри SVG-фрагментов свои системы координат.
    // Передаём только id отдельных импортированных контуров, пока SVGO их не удалил.
    const imported=new Set<string>();
    for(const o of data.objects)if(o.kind==='vector'&&!o.native&&!o.marker)imported.add(prefix+o.id);
    const preserveGeometry=tolerance>0||options.inkMode!==undefined||options.inkTolerance!==undefined||options.inkWidth!==undefined;
    return optimizeSvg(artwork,precision,preserveGeometry,finish,imported);
  }catch(e){
    const text=finish(artwork);
    return {text,processing:{name:'SVGO',before:utf8Size(text),after:null,used:false,error:e instanceof Error?e.message:String(e)}};
  }
}
