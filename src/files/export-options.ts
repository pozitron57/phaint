// Качество экспорта. SVG/PDF остаются векторными, растр обрабатывается только в копии.
export type VectorQuality='maximum'|'high'|'compact';
export type InkMode='pressure'|'mixed'|'per-stroke'|'uniform';
export type ImageMode='original'|'hybrid'|'palette'|'standard'|'mono';
export interface VectorOptions {
  quality:VectorQuality; compression?:number; precision?:number; tolerance?:number; compactThin?:boolean;
  /** Видимые штрихи D/F в экспортной копии. Допуск и ширина — в единицах холста. */
  inkMode?:InkMode; inkTolerance?:number; inkWidth?:number;
  /** Для каждого пропущенного параметра действует прежняя настройка по уровню сжатия. */
  imageMaxSide?:number; // Длинная сторона в пикселях, 0 — исходное разрешение.
  imageQuality?:number; // 10–100 %, 100 — кодирование без потерь.
  imageMode?:ImageMode;
}
export interface SvgExportOptions extends VectorOptions { editable:boolean; svgo?:boolean; gzip?:boolean; grid?:'paths'; vectorMasks?:boolean }
export interface RasterOptions { width:number; /** Только миграция прежнего размера до первого экспорта. */ scale?:number }
export interface ExportSettings {
  format:'svg'|'pdf'|'png'|'jpg';
  includeGrid:boolean;
  svgWhiteBackground:boolean;
  svg:VectorOptions & {editable:boolean;svgo:boolean;gzip?:boolean};
  pdf:VectorOptions & {layout:'pages'|'sheet'};
  png:RasterOptions & {compression:number};
  jpg:RasterOptions & {quality:number};
}
export const VECTOR_QUALITY={
  maximum:{precision:3,tolerance:0,pixelsPerUnit:Infinity,jpeg:1},
  high:{precision:2,tolerance:.04,pixelsPerUnit:3,jpeg:.92},
  compact:{precision:1,tolerance:.12,pixelsPerUnit:1.5,jpeg:.8},
} as const;
export const DETAIL_LOSS_TOLERANCE=3;
export const MAX_CONTOUR_TOLERANCE=14;
export const MAX_VECTOR_COMPRESSION=20;
export const MAX_IMAGE_SIDE=12000;
export const MAX_INK_TOLERANCE=.5;
export const MIN_INK_WIDTH=.1;
export const MAX_INK_WIDTH=24;
/** Старые допуски до 12 не меняются; новый край немного сильнее ослабляет защиту. */
export const contourDetailLoss=(tolerance:number):number=>Math.min(1.1,Math.max(0,(tolerance-DETAIL_LOSS_TOLERANCE)/9));
// Уровень сжатия — целое число, не пиксели. Положения бегунка равномерны;
// внутренние допуски оставляют точные варианты для тонкого почерка. 19 — прежний максимум.
const COMPRESSION_TOLERANCE=[0,.02,.04,.08,.12,.2,.3,.45,.65,.9,1.2,1.6,2.2,3,4.5,6,7.5,9,10.5,12,14] as const;
export const compressionLevel=(value:number):number=>Number.isFinite(value)?Math.round(Math.max(0,Math.min(MAX_VECTOR_COMPRESSION,value))):0;
/** При первом открытии нового диалога выбираем ближайшую ступень старого допуска. */
export function vectorCompression(options:VectorOptions):number {
  if(Number.isFinite(options.compression))return compressionLevel(options.compression!);
  const {tolerance}=vectorOptions(options);let best=0;
  for(let i=1;i<COMPRESSION_TOLERANCE.length;i++)if(Math.abs(COMPRESSION_TOLERANCE[i]-tolerance)<Math.abs(COMPRESSION_TOLERANCE[best]-tolerance))best=i;
  return best;
}
function validInkMode(value:unknown):value is InkMode {
  return value==='pressure'||value==='mixed'||value==='per-stroke'||value==='uniform';
}
export function imageMode(value:unknown):ImageMode {
  return value==='original'||value==='palette'||value==='standard'||value==='mono'?value:'hybrid';
}
/** В старых профилях полей ещё нет. Явно передаём их при подтверждении экспорта. */
export function inkOptions(options?:VectorOptions):{inkMode:InkMode;inkTolerance:number;inkWidth:number} {
  const {inkMode,inkTolerance,inkWidth}=options??{};
  return {
    inkMode:validInkMode(inkMode)?inkMode:'pressure',
    inkTolerance:typeof inkTolerance==='number'&&Number.isFinite(inkTolerance)?Math.max(0,Math.min(MAX_INK_TOLERANCE,inkTolerance)):.12,
    inkWidth:typeof inkWidth==='number'&&Number.isFinite(inkWidth)?Math.max(MIN_INK_WIDTH,Math.min(MAX_INK_WIDTH,inkWidth)):2.9,
  };
}
export function vectorOptions(options?:VectorOptions):{precision:number;tolerance:number;compactThin:boolean;quality:VectorQuality}&ReturnType<typeof inkOptions> {
  if(Number.isFinite(options?.compression)){
    const level=compressionLevel(options!.compression!);
    return {...inkOptions(options),precision:level===0?3:level<4?2:level<14?1:0,tolerance:COMPRESSION_TOLERANCE[level],compactThin:level>=5,quality:level===0?'maximum':level<4?'high':'compact'};
  }
  const preset=VECTOR_QUALITY[options?.quality??'maximum'];
  return {...inkOptions(options),precision:Number.isFinite(options?.precision)?Math.min(4,Math.max(0,Math.round(options!.precision!))):preset.precision,
    tolerance:Number.isFinite(options?.tolerance)?Math.min(MAX_CONTOUR_TOLERANCE,Math.max(0,options!.tolerance!)):preset.tolerance,
    compactThin:options?.compactThin===true,quality:options?.quality??'maximum'};
}
export function defaultExportSettings():ExportSettings {
  return {format:'pdf',includeGrid:true,svgWhiteBackground:false,svg:{quality:'maximum',editable:false,svgo:false},pdf:{quality:'maximum',layout:'pages'},png:{width:0,compression:6},jpg:{width:0,quality:95}};
}

/** Только черновик Cmd+E. У старых профилей не оставляем скрытое упрощение
 * контуров, а «Смешанный» переводим в режим с полным сохранением нажима. */
export function exportDraft(settings:ExportSettings):ExportSettings {
  const draft=structuredClone(settings);
  draft.svg.editable=false;
  for(const options of [draft.svg,draft.pdf]){
    const ink=inkOptions(options);
    if(ink.inkMode==='mixed')ink.inkMode='pressure';
    Object.assign(options,ink);
    options.quality='maximum';
    delete options.compression;
    delete options.precision;
    delete options.tolerance;
    delete options.compactThin;
    if(options.imageMode!=='original'&&options.imageMode!=='mono')options.imageMode='hybrid';
    options.imageQuality??=80;
  }
  return draft;
}
/** Скрытая сетка и промежутки за исходными страницами PDF в файл не попадают. */
export function exportHasGrid(settings:ExportSettings,visible:boolean,pdfPages=0):boolean {
  return visible&&settings.includeGrid&&!(settings.format==='pdf'&&pdfPages>0&&settings.pdf.layout==='pages');
}
export function normalizeExportSettings(settings:ExportSettings,raw?:unknown):void {
  if(!['svg','pdf','png','jpg'].includes(settings.format))settings.format='pdf';
  settings.includeGrid=settings.includeGrid!==false;
  if(settings.pdf.layout!=='sheet')settings.pdf.layout='pages';
  for(const field of ['svg','pdf'] as const)if(!Object.hasOwn(VECTOR_QUALITY,settings[field].quality))settings[field].quality='maximum';
  for(const field of ['svg','pdf'] as const){
    const source=raw&&typeof raw==='object'?(raw as Record<string,unknown>)[field]:undefined;
    const saved=source&&typeof source==='object'?source as Record<string,unknown>:{};
    if(field==='svg'&&typeof saved.gzip==='boolean')settings.svg.gzip=saved.gzip;
    if(validInkMode(saved.inkMode))settings[field].inkMode=saved.inkMode;
    if(saved.imageMode!==undefined)settings[field].imageMode=imageMode(saved.imageMode);
    const compression=saved.compression;
    if(typeof compression==='number'&&Number.isFinite(compression))settings[field].compression=compressionLevel(compression);
    else delete settings[field].compression;
    for(const key of ['imageMaxSide','imageQuality'] as const){
      const value=saved[key];
      if(typeof value!=='number'||!Number.isFinite(value))delete settings[field][key];
      else settings[field][key]=key==='imageMaxSide'?Math.round(Math.max(0,Math.min(MAX_IMAGE_SIDE,value))):Math.round(Math.max(10,Math.min(100,value)));
    }
    if(saved.compactThin===true)settings[field].compactThin=true;
    else delete settings[field].compactThin;
    const numericKeys=['precision','tolerance','inkWidth','inkTolerance'] as const;
    for(const key of numericKeys){
      const value=saved[key];if(typeof value==='number'&&Number.isFinite(value))settings[field][key]=value;
    }
    const values=vectorOptions(settings[field]);
    for(const key of numericKeys)if(settings[field][key]!==undefined)settings[field][key]=values[key];
  }
  for(const field of ['png','jpg'] as const){
    const options=settings[field];options.width=Math.round(Math.max(0,Math.min(12000,options.width)));
    const source=raw&&typeof raw==='object'?(raw as Record<string,unknown>)[field]:undefined;
    if(!options.width&&source&&typeof source==='object'){
      const scale=(source as Record<string,unknown>).scale;
      if(typeof scale==='number'&&[1,2,3,4].includes(scale))options.scale=scale;
    }
  }
  settings.png.compression=Math.round(Math.min(9,Math.max(0,settings.png.compression)));
  settings.jpg.quality=Math.round(Math.min(100,Math.max(10,settings.jpg.quality)));
}
/** Максимальная ширина с учётом пропорций: до 24 Мп и 12 000 px по каждой стороне. */
export function rasterWidthLimit(width:number,height:number):number {
  const ratio=width/height;return Math.max(1,Math.min(12000,Math.floor(12000*ratio),Math.floor(Math.sqrt(24000000*ratio))));
}
export function rasterSize(width:number,height:number,targetWidth:number):{width:number;height:number} {
  const w=Math.max(1,Math.min(rasterWidthLimit(width,height),Math.round(targetWidth)));
  return {width:w,height:Math.max(1,Math.min(12000,Math.round(w*height/width),Math.floor(24000000/w)))};
}
/** Максимальное растяжение матрицы, в том числе при повороте/отражении/сдвиге осей. */
export function matrixScale(m?:{a:number;b:number;c:number;d:number}):number {
  if(!m)return 1;
  const u=Math.hypot(m.a+m.d,m.b-m.c),v=Math.hypot(m.a-m.d,m.b+m.c);
  return (u+v)/2;
}
export function exportImageSize(width:number,height:number,worldWidth:number,worldHeight:number,quality:VectorQuality,imageMaxSide?:number):{width:number;height:number} {
  if(imageMaxSide===0||(imageMaxSide===undefined&&quality==='maximum'))return {width,height};
  const density=VECTOR_QUALITY[quality].pixelsPerUnit;
  const longest=Math.max(width,height);
  const scale=imageMaxSide===undefined?Math.max(worldWidth*density/width,worldHeight*density/height):imageMaxSide/longest;
  const factor=Math.min(1,scale,MAX_IMAGE_SIDE/longest,Math.sqrt(16000000/(width*height)));
  const w=Math.max(1,Math.round(width*factor)),h=Math.max(1,Math.min(Math.round(height*factor),Math.floor(16000000/w)));
  return {width:w,height:h};
}
