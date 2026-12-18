// Формат документа: обычные векторные пути SVG + точные данные штрихов в metadata.
// Хеш видимого SVG защищает внешние правки: при несовпадении читается сам SVG, а не старая metadata.
// Всё тяжёлое (контуры, JSON, хеш) вызывается в Worker, без остановки пера.
import { t } from '../core/language.ts';
import { erasureMask, flatErasures, MAX_ERASURES, type Erasures } from '../core/erasures.ts';
import { maskedSvg } from '../core/svg-mask.ts';
import { vectorErasedSvg } from './eraser-clip.ts';
import { bboxUnion, matBBox, type Mat, type BBox } from '../core/geom.ts';
import { type Loops } from '../core/outline.ts';
import { identity, shapePoints, strokeLoops, withShapeBounds, MIN_GAMMA, MAX_GAMMA, type ArrowHeadStyle, type ShapeData } from '../core/shapes.ts';
import { objectMatrix, localBounds } from '../core/transform.ts';
import type { GridSettings } from '../core/settings.ts';
import { makeStroke, makeSvg, makeImage, isPdfPage, strokeBBox, type Obj, type StrokeObj, type VectorObj, type SvgObj, type ImageObj } from '../core/types.ts';
import { polygonArea, insideClip, withClipBounds } from '../core/clip.ts';
import { gridSvg } from './grid-svg.ts';
import { matrixScale, vectorOptions, contourDetailLoss, type SvgExportOptions } from './export-options.ts';
import { compactContours, inkBoundary, retracesInk } from './contour-export.ts';
import { inkExporter } from './ink-export.ts';
import { imageMarkup, flattenLayers, type ImageLayers } from './image-layers.ts';
import { packInkPoints, unpackInkPoints } from './ink-points.ts';
import { utf8Size } from './file-stats.ts';
import { base64, fromBase64 } from './binary.ts';
import type { PdfPaper, PdfSource } from './pdf-types.ts';
import { DEFAULT_SVG_VERSION, SVG11_VERSION, XLINK_NAMESPACE, pdfPageSvgVersion, type SvgVersion } from './svg-version.ts';

export const MAX_FILE_BYTES = 256 * 1024 * 1024;
export interface SavedView { scale: number; rotSteps: number; x: number; y: number }
export interface DocumentData {
  /** Выделение в SVG/буфере: страницы становятся самостоятельными векторными объектами. */
  standalonePages?:boolean;
  objects: Obj[]; grid: GridSettings; view: SavedView; baseScale?: number; emptyBounds?:BBox;
  pdf?:PdfSource;
  pdfPaper?:PdfPaper[];
  /** Версия только для текущей записи SVG, независимо от сжатия и metadata. */
  svgVersion?:SvgVersion;
  /** Белая подложка SVG занимает весь viewBox и не входит в объекты рисунка. */
  whiteBackground?:boolean;
  /** Точная рамка только для прозрачного слоя пометок PDF. */
  exportBounds?:BBox;
  /** Только для записи области: в metadata остаются локальные clip каждого объекта. */
  exportArea?: {bounds:BBox;matrix:Mat;width:number;height:number};
  /** Параметры только экспортной копии; в рабочие SVG/резервные копии не записываются. */
  exportOptions?:SvgExportOptions;
  /** Только для вывода в SVG/PDF. У копий одного скриншота общие слои. */
  imageLayers?:Map<number,ImageLayers>;
  /** Для PNG/JPG нужны исходные пиксели. Число внутренних векторных рёбер на размер растра не влияет. */
  rasterOutput?:true;
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s: string): string => s.replace(/&(quot|gt|lt|amp);/g, (_, key: string) => ({ quot: '"', gt: '>', lt: '<', amp: '&' })[key]!);

function encodePoints(pts: Float32Array): string {
  return base64(new Uint8Array(pts.buffer, pts.byteOffset, pts.byteLength));
}
function decodePoints(s: string): Float32Array {
  const bytes = fromBase64(s);
  if (bytes.length % 12 || bytes.length === 0) throw new Error(t('error.strokePoints'));
  return new Float32Array(bytes.buffer);
}
function validatePoints(pts:Float32Array):void {
  for (let i = 0; i < pts.length; i++) {
    if (!Number.isFinite(pts[i]) || Math.abs(pts[i]) > 1e12 || (i % 3 === 2 && (pts[i] <= 0 || pts[i] > 1e6))) {
      throw new Error(t('error.strokeCoordinates'));
    }
  }
}

const markerStyle={marker:true,native:true,multiply:true,stroke:'none',strokeWidth:0,
  fillRule:'nonzero',linecap:'butt',linejoin:'miter'} as const;

function storedObjects(objects:Obj[]):Obj[] {
  return objects.map(o=>{
    if(o.kind!=='stroke'||!o.marker||o.shape||o.pts.length<=6)return o;
    const d=inkBoundary(strokeLoops(o),matrixScale(o.matrix),loopsToSvg);
    if(!d)return o;
    // Сохраняем ту же рамку выбора и локальную систему прежней маски/обрезки.
    const {id,z,ox,oy,bbox,clip,erasures,groups}=o;
    return {kind:'vector',id,z,ox,oy,bbox,d:compactPath(d),bounds:strokeBBox(0,0,o.pts),matrix:o.matrix??identity(),
      ...markerStyle,fill:o.color,opacity:o.opacity??1,clip,erasures,groups} satisfies VectorObj;
  });
}

/** Первый экземпляр задаёт id общих пикселей. Размер, матрица и маска принадлежат каждой копии. */
function sharedImages(objects:Obj[],omitPdf=false):Map<string,ImageObj> {
  const first=new Map<string,ImageObj>(),shared=new Map<string,ImageObj>();
  for(const o of objects)if(o.kind==='image'&&!(omitPdf&&o.pdfPage)){
    const owner=first.get(o.source);
    if(owner)shared.set(o.source,owner);
    else first.set(o.source,o);
  }
  return shared;
}

/** Минимальная версия, которая восстановит все объекты с тем же внешним видом. */
function dataVersion(data: DocumentData): number {
  const {objects} = data;
  if(data.pdfPaper)return 19;
  if (objects.some(o => o.kind === 'vector' && o.marker)) return 17;
  if (objects.some(o => o.kind === 'stroke' && o.shape?.kind==='rectangle')) return 16;
  if (objects.some(o => o.kind === 'stroke' && o.shape?.negativeAxes)) return 15;
  if (objects.some(o => o.kind === 'stroke' && (o.shape?.pv || o.shape?.xLimit!==undefined))) return 14;
  if (objects.some(o => o.kind === 'stroke' && o.nibAspect !== undefined)) return 13;
  if (objects.some(o => o.kind === 'stroke' && o.nibAngle !== undefined)) return 12;
  if (objects.some(o => o.kind === 'stroke' && o.brush === 'round')) return 11;
  if (objects.some(o => o.groups?.length)) return 10;
  if (objects.some(o => isPdfPage(o) && (o.matrix || o.clip || o.erasures))) return 9;
  if (objects.some(o => o.kind === 'image' && o.erasures?.length)) return 8;
  if (objects.some(o => (o.kind === 'svg' || o.kind === 'vector') && o.multiply)) return 7;
  if (objects.some(o => isPdfPage(o) && o.kind === 'svg')) return 6;
  if (data.pdf) return 5;
  if (objects.some(o => o.kind === 'stroke' && o.dash?.dots)) return 4;
  return objects.some(o => o.clip) ? 3 : 2;
}

/** Резервная копия и SVG используют одно представление пятен и параметрических фигур. */
export function encodeData(data: DocumentData, references = false, vectorPrefix='phaint-'): string {
  const stored={...data,objects:storedObjects(data.objects)};
  return metadataJson(stored,references,vectorPrefix,packedAxes(stored.objects));
}

function packedAxes(objects:Obj[]):Map<number,string> {
  const axes=new Map<number,string>();
  for(const o of objects)if(o.kind==='stroke'&&!o.shape&&!o.marker){
    const bytes=packInkPoints(o.pts);
    if(bytes)axes.set(o.id,base64(bytes));
  }
  return axes;
}

/** В .phaint все оси, включая маркеры и фигуры, пишутся в общий двоичный блок.
 * В описании остаётся число троек. Никаких промежуточных строк base64 для них. */
export function phaintManifest(data:DocumentData) {
  return documentFields(data,false,'phaint-','binary',sharedImages(data.objects,true));
}

function metadataJson(...args:Parameters<typeof documentFields>):string {
  return JSON.stringify(documentFields(...args));
}

function documentFields(data:DocumentData,references:boolean,vectorPrefix:string,axes:Map<number,string>|undefined|'binary',images=sharedImages(data.objects),preciseMarkers?:Map<number,string>) {
  let version=references&&data.imageLayers?.size?20:dataVersion(data);
  const objects=data.objects.map(o=>{
    const {bbox,...fields}=o;
    if(fields.erasures){
      if(fields.erasures.length>MAX_ERASURES)throw new Error(t('error.eraserPath'));
      fields.erasures=flatErasures(fields.erasures);
    }
    if(o.kind==='stroke'){
      if(axes==='binary')return {...fields,pts:o.pts.length/3};
      // Старый SVG может содержать ось, построенную по другим правилам. Сокращаем
      // запись только при точном совпадении всех Float32, включая толщину.
      if(o.shape&&o.pts.length>15){
        const width=o.pts[2],axis=shapePoints(o.shape,width);
        if(axis.length===o.pts.length&&axis.every((v,i)=>Object.is(v,o.pts[i]))){
          version=Math.max(version,17);
          return {...fields,pts:undefined,width};
        }
      }
      const ink=axes?.get(o.id);
      if(ink){
        version=Math.max(version,18);
        return {...fields,pts:undefined,samples:o.pts.length/3,ink};
      }
      return {...fields,pts:encodePoints(o.pts)};
    }
    if(o.kind==='vector'){
      const path=references&&!preciseMarkers?.has(o.id)?{d:undefined,asset:o.id}:{d:o.d};
      if(o.marker){
        const {id,z,ox,oy,matrix,bounds,fill,opacity,groups,clip}=o;
        return {kind:'vector',marker:true,id,z,ox,oy,matrix,bounds,fill,opacity,groups,clip,erasures:fields.erasures,...path};
      }
      return {...fields,...path};
    }
    if(axes==='binary'&&o.pdfPage){
      if(!data.pdf)throw new Error(t('error.pdfPageSource'));
      if(o.kind==='image')return {...fields,source:undefined};
    }
    const owner=o.kind==='image'?images.get(o.source):undefined;
    if(!references&&owner&&owner.id!==o.id){
      version=Math.max(version,17);
      return {...fields,source:undefined,imageRef:owner.id};
    }
    return {...fields,source:references?undefined:o.source,asset:references?(owner?.id??o.id):undefined};
  });
  return {version,grid:data.grid,view:data.view,baseScale:data.baseScale,emptyBounds:data.emptyBounds,pdf:data.pdf,pdfPaper:data.pdfPaper,whiteBackground:data.whiteBackground||undefined,
    vectorPrefix:references&&vectorPrefix!=='phaint-'?vectorPrefix:undefined,objects};
}

function finite(v: unknown, min = -1e12, max = 1e12): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new Error(t('error.documentNumber'));
  return v;
}
function object(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(t('error.documentDamaged'));
  return v as Record<string, unknown>;
}

function readArrowHead(s: Record<string, unknown>): ArrowHeadStyle {
  return {headLength:finite(s.headLength,.1,100),headWidth:finite(s.headWidth,.1,100),headType:s.headType==='filled'?'filled':'open',
    ...(s.headRound===undefined?{}:{headRound:finite(s.headRound,0,1)})};
}

export function decodeData(text: string): DocumentData {
  if (text.length > MAX_FILE_BYTES) throw new Error(t('error.documentSize'));
  return readDocument(object(JSON.parse(text)));
}

/** Единая проверка восстановленных полей SVG, резервной копии и .phaint. */
export function readDocument(raw:Record<string,unknown>,format:'metadata'|'phaint'='metadata'):DocumentData {
  const version = raw.version;
  if (typeof version!=='number'||!Number.isInteger(version)||version<1||version>20) throw new Error(t('error.documentVersion'));
  if (!Array.isArray(raw.objects) || raw.objects.length > 500000) throw new Error(t('error.objectList'));
  const ids = new Set<number>();
  const images=new Map<number,string>();
  for(const item of raw.objects)if(item?.kind==='image'&&typeof item.source==='string')images.set(item.id,item.source);
  const validatedImages=new Set<string>();
  let pointBytes = 0;
  const objects = raw.objects.map((item): Obj => {
    const o = object(item);
    const id = finite(o.id, 1, Number.MAX_SAFE_INTEGER - 1);
    const z = finite(o.z, 0, Number.MAX_SAFE_INTEGER - 1);
    if (!Number.isInteger(id) || !Number.isInteger(z) || ids.has(id)) throw new Error(t('error.objectId'));
    ids.add(id);
    const x = finite(o.ox), y = finite(o.oy);
    const clipped=<T extends Obj>(value:T):T=>{
      if(o.groups!==undefined){
        if(!Array.isArray(o.groups)||!o.groups.length||!o.groups.every(g=>typeof g==='string'&&g.length>0)
          ||new Set(o.groups).size!==o.groups.length)throw new Error(t('error.object'));
        value={...value,groups:o.groups};
      }
      if(o.clip===undefined)return value;
      if(!Array.isArray(o.clip)||o.clip.length<3||o.clip.length>256)throw new Error(t('error.crop'));
      const clip=o.clip.map(p=>{const point=object(p);return {x:finite(point.x),y:finite(point.y)};});
      if(Math.abs(polygonArea(clip))<1e-8||!clip.every(p=>insideClip(clip,p)))throw new Error(t('error.crop'));
      return withClipBounds({...value,clip});
    };
    if (o.kind === 'stroke' && typeof o.color === 'string' && /^#[\da-f]{3,8}$/i.test(o.color)) {
      const extra:{-readonly [K in keyof StrokeObj]?:StrokeObj[K]}={};
      if(o.brush==='round'&&!o.shape&&!o.marker)extra.brush='round';
      if(version>=12&&extra.brush&&o.nibAngle!==undefined){
        extra.nibAngle=finite(o.nibAngle,-Math.PI,Math.PI);
        if(version>=13&&o.nibAspect!==undefined)extra.nibAspect=finite(o.nibAspect,.1,1);
      }
      if(o.opacity!==undefined)extra.opacity=finite(o.opacity,.01,1);
      if(o.marker===true)extra.marker=true;
      if(o.matrix!==undefined&&extra.marker)extra.matrix=matrix(o.matrix);
      if(o.erasures!==undefined)extra.erasures=marks(o.erasures);
      if(o.dash!==undefined){const d=object(o.dash);extra.dash={length:finite(d.length,.001,1e6),gap:finite(d.gap,.01,1e6),round:d.round!==false,...(d.dots===true?{dots:true}:{}),...(d.offset===undefined?{}:{offset:finite(d.offset)})};}
      if(o.shape!==undefined){const s=object(o.shape);
        if(!['line','arrow','coordinates','ellipse','rectangle','sine','parabola','hyperbola','adiabat'].includes(String(s.kind)))throw new Error(t('error.shape'));
        extra.shape={kind:s.kind as ShapeData['kind'],frame:matrix(s.frame),length:finite(s.length),height:finite(s.height),bend:finite(s.bend),amplitude:finite(s.amplitude,0,1e9),period:finite(s.period,.01,1e9),cycles:finite(s.cycles,0,1000),...readArrowHead(s),both:s.both===true};
        if(s.headGridStep!==undefined&&(s.kind==='arrow'||s.kind==='line'||s.kind==='coordinates'))extra.shape.headGridStep=finite(s.headGridStep,1,10000);
        if((s.kind==='arrow'||s.kind==='line')&&s.otherHead!==undefined)extra.shape.otherHead=readArrowHead(object(s.otherHead));
        if(s.kind==='arrow'&&s.headAtStart===true)extra.shape.headAtStart=true;
        if(s.kind==='line'&&s.savedHeadStyle===true)extra.shape.savedHeadStyle=true;
        if(s.kind==='adiabat')extra.shape.gamma=finite(s.gamma,MIN_GAMMA,MAX_GAMMA);
        if(s.kind==='rectangle'){
          const {a,b,c,d}=extra.shape.frame;
          if(a*d===b*c)throw new Error(t('error.shape'));
          if(version<16||typeof s.filled!=='boolean'||!extra.shape.length||!extra.shape.height)throw new Error(t('error.shape'));
          extra.shape.cornerRound=finite(s.cornerRound,0,1);
          extra.shape.filled=s.filled;
        }
        if(version>=15&&s.negativeAxes!==undefined){
          if(s.kind!=='coordinates')throw new Error(t('error.shape'));
          const axes=object(s.negativeAxes);
          extra.shape.negativeAxes={x:finite(axes.x,0),y:finite(axes.y,0)};
        }
        if(version>=14&&s.pv!==undefined){
          if(s.kind!=='hyperbola'&&s.kind!=='adiabat')throw new Error(t('error.shape'));
          const pv=object(s.pv);
          extra.shape.pv={diagonal:finite(pv.diagonal,1e-6),start:finite(pv.start,1e-12),end:finite(pv.end,1e-12)};
        }
        if(version>=14&&s.xLimit!==undefined){
          if(s.pv!==undefined||s.kind!=='hyperbola'&&s.kind!=='adiabat')throw new Error(t('error.shape'));
          extra.shape.xLimit=finite(s.xLimit,0,extra.shape.length);
        }
        if(s.controls!==undefined){
          if(!['line','arrow'].includes(String(s.kind))||!Array.isArray(s.controls)||s.controls.length<1||s.controls.length>2)throw new Error(t('error.bezier'));
          extra.shape.controls=s.controls.map(value=>{const p=object(value);return {x:finite(p.x),y:finite(p.y)};});
        }
      }
      let pts:Float32Array;
      if(o.pts instanceof Float32Array&&o.pts.length&&o.pts.length%3===0)pts=o.pts;
      else if(typeof o.pts==='string')pts=decodePoints(o.pts);
      else if(version>=18&&typeof o.ink==='string'&&!extra.shape&&!extra.marker){
        const count=finite(o.samples,1,Math.floor((MAX_FILE_BYTES-pointBytes)/16));
        if(!Number.isInteger(count)||o.ink.length>count*16)throw new Error(t('error.pointLimit'));
        try{pts=unpackInkPoints(fromBase64(o.ink),count);}
        catch{throw new Error(t('error.strokePoints'));}
      }
      else if(version>=17&&o.pts===undefined&&extra.shape)pts=shapePoints(extra.shape,finite(o.width,Number.MIN_VALUE,1e6));
      else throw new Error(t('error.strokePoints'));
      pointBytes+=pts.byteLength*4/3;
      if(pointBytes>MAX_FILE_BYTES)throw new Error(t('error.pointLimit'));
      validatePoints(pts);
      return clipped(withShapeBounds({...makeStroke(id,z,x,y,pts,o.color),...extra}));
    }
    const blend=o.multiply===true?{multiply:true}:{};
    if(o.kind==='vector'&&typeof o.d==='string'){
      const bounds=box(o.bounds),m=matrix(o.matrix);
      const style=version>=17&&o.marker===true?markerStyle:{
        stroke:paint(o.stroke),strokeWidth:finite(o.strokeWidth,0,1e6),
        fillRule:o.fillRule==='evenodd'?'evenodd':'nonzero',linecap:o.linecap==='square'?'square':o.linecap==='round'?'round':'butt',
        linejoin:o.linejoin==='bevel'?'bevel':o.linejoin==='round'?'round':'miter',
        ...blend,...(o.background===true?{background:true}:{}),...(o.native===true?{native:true}:{}),
      } as const;
      const vector:VectorObj={kind:'vector',id,z,ox:x,oy:y,matrix:m,bounds,bbox:bounds,d:o.d,
        ...style,fill:paint(o.fill),opacity:finite(o.opacity,0,1),
        ...(o.erasures===undefined?{}:{erasures:marks(o.erasures)})};
      return clipped({...vector,bbox:matBBox(objectMatrix(vector),bounds)});
    }
    // У ссылки .phaint v3 миниатюру подготовит PDF.js до показа документа.
    const fromPdf=format==='phaint'&&o.kind==='image'&&o.pdfPage!==undefined;
    const source=fromPdf?'':o.kind==='image'&&version>=17&&o.imageRef!==undefined?images.get(finite(o.imageRef,1,Number.MAX_SAFE_INTEGER-1)):o.source;
    if ((o.kind === 'svg' || o.kind === 'image') && typeof source === 'string' && source.length <= MAX_FILE_BYTES) {
      const width=finite(o.width,0.001,1e9), height=finite(o.height,0.001,1e9);
      const pageRef=<T extends SvgObj|ImageObj>(value:T):T=>{
        if(o.pdfPage===undefined)return value;
        const page=object(o.pdfPage),index=finite(page.index,0,9999);
        if(!Number.isInteger(index))throw new Error(t('error.pdfPage'));
        return {...value,pdfPage:{index,transform:matrix(page.transform)}};
      };
      let media:SvgObj|ImageObj;
      if(o.kind==='image') {
        if(!fromPdf&&!validatedImages.has(source)){
          if(!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(source))throw new Error(t('error.image'));
          validatedImages.add(source);
        }
        media=makeImage(id,z,x,y,width,height,source);
      }else media={...makeSvg(id,z,x,y,width,height,source),...blend};
      if(o.erasures!==undefined)media={...media,erasures:marks(o.erasures)};
      return pageRef(clipped(withMatrix(media,o.matrix)));
    }
    throw new Error(t('error.object'));
  });
  const grid = object(raw.grid), view = object(raw.view);
  let pdf:PdfSource|undefined;
  if(raw.pdf!==undefined){
    const source=object(raw.pdf);
    if(typeof source.name!=='string'||typeof source.data!=='string'||source.data.length>MAX_FILE_BYTES||source.data.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(source.data)||!/%PDF-[12]\.\d/.test(atob(source.data.slice(0,1368))))throw new Error(t('error.pdfSource'));
    pdf={name:source.name,data:source.data};
  }
  if(objects.some(isPdfPage)&&!pdf)throw new Error(t('error.pdfPageSource'));
  let pdfPaper:PdfPaper[]|undefined;
  if(raw.pdfPaper!==undefined){
    if(pdf||!Array.isArray(raw.pdfPaper)||!raw.pdfPaper.length||raw.pdfPaper.length>500)throw new Error(t('error.pdfPage'));
    pdfPaper=raw.pdfPaper.map(value=>{
      const p=object(value),area=box(p.area);
      if(area.minX>=area.maxX||area.minY>=area.maxY)throw new Error(t('error.pdfPageSize'));
      return {width:finite(p.width,Number.MIN_VALUE,1e7),height:finite(p.height,Number.MIN_VALUE,1e7),area};
    });
  }
  if (typeof grid.enabled !== 'boolean') throw new Error(t('error.gridSettings'));
  const rotSteps = finite(view.rotSteps, 0, 15);
  if (!Number.isInteger(rotSteps)) throw new Error(t('error.rotation'));
  return { objects, ...(raw.whiteBackground===true?{whiteBackground:true}:{}), ...(pdf?{pdf}:{}), ...(pdfPaper?{pdfPaper}:{}), ...(raw.emptyBounds?{emptyBounds:box(raw.emptyBounds)}:{}), ...(raw.baseScale === undefined ? {} : {baseScale:finite(raw.baseScale,0.05,32)}), grid: { enabled: grid.enabled, step: finite(grid.step, 1, 10000), ...(grid.save===undefined?{}:{save:grid.save===true}) },
    view: { scale: finite(view.scale, 0.05, 32), rotSteps, x: finite(view.x), y: finite(view.y) } };
}

function matrix(v:unknown):Mat {
  const m=object(v);return {a:finite(m.a),b:finite(m.b),c:finite(m.c),d:finite(m.d),e:finite(m.e),f:finite(m.f)};
}
function box(v:unknown):BBox {const b=object(v);return {minX:finite(b.minX),minY:finite(b.minY),maxX:finite(b.maxX),maxY:finite(b.maxY)};}
function paint(v:unknown):string {
  if(typeof v!=='string'||! /^(none|transparent|[a-z]+|#[\da-f]{3,8}|rgba?\([\d\s.,%]+\))$/i.test(v))throw new Error(t('error.svgColor'));return v;
}
function marks(v:unknown):Erasures {
  if(!Array.isArray(v)||v.length>MAX_ERASURES)throw new Error(t('error.eraserPath'));
  return erasureMask(v.map(mark=>{if(!Array.isArray(mark)||(mark.length!==5&&mark.length!==11))throw new Error(t('error.eraserPath'));return mark.map((x,i)=>finite(x,i===4?.001:-1e12,i===4?1e6:1e12));}));
}
function withMatrix<T extends Exclude<Obj,StrokeObj|VectorObj>>(o:T,value:unknown):T {
  if(value===undefined)return o;const next={...o,matrix:matrix(value)};
  return {...next,bbox:matBBox(objectMatrix(next),localBounds(next))};
}
const position=(n:number,precision?:number):string=>String(precision===undefined?n:Math.round(n*10**precision)/10**precision);
// Коэффициенты масштаба/поворота не округляются: это изменило бы весь объект.
const transform=(m:Mat,precision?:number):string=>`matrix(${m.a} ${m.b} ${m.c} ${m.d} ${position(m.e,precision)} ${position(m.f,precision)})`;
const compactPath=(d:string):string=>d.replace(/\s+/g,' ').replace(/\s*([a-zA-Z,])\s*/g,'$1').replace(/(\d) +(?=[+-])/g,'$1').trim();
const black=(color:string):boolean=>['black','#000','#000000','rgb(0, 0, 0)'].includes(color);
function clippedSvg(body:string,o:Obj,id:string):string {
  if(!o.clip)return body;
  const d=o.clip.map((p,i)=>`${i?'L':'M'}${p.x} ${p.y}`).join('')+'Z';
  return `<defs><clipPath id="${id}" clipPathUnits="userSpaceOnUse"><path d="${d}"/></clipPath></defs><g clip-path="url(#${id})">${body}</g>`;
}
function vectorAttributes(o:VectorObj):string {
  return `${black(o.fill)?'':` fill="${esc(o.fill)}"`}${o.stroke==='none'?'':` stroke="${esc(o.stroke)}" stroke-width="${o.strokeWidth}"`}`
    +`${o.fillRule==='nonzero'?'':` fill-rule="${o.fillRule}"`}${o.linecap==='butt'?'':` stroke-linecap="${o.linecap}"`}`
    +`${o.linejoin==='miter'?'':` stroke-linejoin="${o.linejoin}"`}${o.opacity===1?'':` opacity="${o.opacity}"`}`;
}

const multiplyStyle=' style="mix-blend-mode:multiply"';

/** Та же геометрия квадратичных кривых, что в view/draw.ts. */
export function loopsToSvg(loops: Loops, precision=3, units=1): string {
  const out: string[] = [];
  const coarse=precision!==3,grid=10**precision,unit=(coarse?grid*2:1000)/units;
  const number=(value:number)=>{const s=String(value/unit);return value>0&&value<unit?s.slice(1):value<0&&value>-unit?'-'+s.slice(2):s;};
  const pair=(x:number,y:number)=>number(x)+(y<0?'':' ')+number(y);
  for (const p of loops) {
    const n = p.length / 2;
    if (n < 3) continue;
    // В экспортных пресетах сначала округляем контрольный многоугольник, затем берём
    // середины рёбер. Поэтому T остаётся точным отражением и не накапливает ошибку.
    let cx=coarse?Math.round(p[0]*grid)*2:0,cy=coarse?Math.round(p[1]*grid)*2:0;
    let x=coarse?(Math.round(p[p.length-2]*grid)*2+cx)/2:Math.round((p[p.length-2]+p[0])*500);
    let y=coarse?(Math.round(p[p.length-1]*grid)*2+cy)/2:Math.round((p[p.length-1]+p[1])*500),previous='M';
    out.push('M'+pair(x,y));
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      // Контрольная точка следующего сегмента — отражение предыдущей: команда T
      // почти вдвое короче Q. Каждые 16 сегментов Q ограничивает накопление округления.
      const nextCX=coarse?Math.round(p[2*j]*grid)*2:0,nextCY=coarse?Math.round(p[2*j+1]*grid)*2:0;
      const nx=coarse?(cx+nextCX)/2:Math.round((p[2*i]+p[2*j])*500);
      const ny=coarse?(cy+nextCY)/2:Math.round((p[2*i+1]+p[2*j+1])*500),q=i%16===0;
      const rx=nx-x,ry=ny-y,upper=q?'Q':'T',lower=q?'q':'t';
      let absolute=pair(nx,ny),relative=pair(rx,ry);
      // Без промежуточных массивов и регулярных выражений на каждой паре координат.
      if(q){if(!coarse){cx=Math.round(p[2*i]*1000);cy=Math.round(p[2*i+1]*1000);}absolute=pair(cx,cy)+(nx<0?'':' ')+absolute;relative=pair(cx-x,cy-y)+(rx<0?'':' ')+relative;}
      const a=(previous===upper?(absolute[0]==='-'?'':' '):upper)+absolute;
      const r=(previous===lower?(relative[0]==='-'?'':' '):lower)+relative,useRelative=r.length<a.length;
      out.push(useRelative?r:a);previous=useRelative?lower:upper;x=nx;y=ny;
      if(coarse){cx=nextCX;cy=nextCY;}
    }
    out.push('Z');
  }
  return out.join('');
}

async function hash(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}

export function exportSize(data: DocumentData): {x:number;y:number;width:number;height:number} {
  if(data.exportBounds){const b=data.exportBounds;return {x:b.minX,y:b.minY,width:b.maxX-b.minX,height:b.maxY-b.minY};}
  let box=data.objects[0]?.bbox??data.emptyBounds??{minX:0,minY:0,maxX:1280,maxY:800};
  for(let i=1;i<data.objects.length;i++)box=bboxUnion(box,data.objects[i].bbox);
  const area=data.exportArea;
  if(area)return {x:0,y:0,width:area.width,height:area.height};
  const step=data.grid.enabled&&data.grid.save?data.grid.step:1;
  const x=Math.floor((box.minX-12)/step)*step,y=Math.floor((box.minY-12)/step)*step;
  return {x,y,width:Math.ceil((box.maxX+12)/step)*step-x,height:Math.ceil((box.maxY+12)/step)*step-y};
}

/** Рамка учитывает сетку, даже когда SVGO получает только рисунок. */
export async function svgArtwork(data:DocumentData,precision:number,mode:'document'|'export'|'svgo') {
  data={...data,objects:storedObjects(data.objects)};
  // Вложенный SVG из другого редактора может уже содержать наши старые id.
  const sources=data.objects.flatMap(o=>o.kind==='svg'?[o.source]:[]);
  let prefix='phaint-',attempt=0;
  while(sources.some(source=>source.includes(prefix)))prefix=`phaint${++attempt}-`;
  const area=data.exportArea;
  const exportPrecision=data.exportOptions?precision:undefined;
  const {x,y,width,height}=exportSize(data);
  const version = data.svgVersion ?? DEFAULT_SVG_VERSION;
  const legacy = version === '1.1';
  const xlink = legacy && data.objects.some(o => o.kind === 'image') ? XLINK_NAMESPACE : '';
  const head = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg"${legacy ? SVG11_VERSION : ''}${xlink} width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}">\n`;
  const parts: string[] = [];
  const options=vectorOptions(data.exportOptions),preciseMarkers=new Map<number,string>();
  const compactMarker=options.tolerance&&data.objects.some(o=>o.kind==='vector'&&o.marker)
    ?(await import('./marker-export.ts')).compactMarkerPath:undefined;
  let precisePathBytes=0;
  const images=sharedImages(data.objects),href=legacy?'xlink:href':'href';
  // Метки нужны только для ссылок из metadata. Настоящие id масок и symbol сохраняются.
  const assetMarkup=(id:number,content:string)=>mode==='document'
    ?`<!--phaint-asset-${id}-->${content}<!--phaint-end-${id}-->`:content;
  if(images.size){
    parts.push('<defs>');
    for(const o of images.values()){
      const content=imageMarkup('100%','100%',href,o.source,data.imageLayers?.get(o.id));
      parts.push(assetMarkup(o.id,`<symbol id="${prefix}image-${o.id}">${content}</symbol>`));
    }
    parts.push('</defs>');
  }
  const erase=data.exportOptions?.vectorMasks?vectorErasedSvg:maskedSvg;
  const opt=data.exportOptions;
  const ink=!data.rasterOutput&&opt&&(opt.inkMode!==undefined||opt.inkTolerance!==undefined||opt.inkWidth!==undefined)
    ?inkExporter(options,matrixScale(area?.matrix),loopsToSvg):undefined;
  const areaTransform=area?` transform="${transform(area.matrix,ink?undefined:exportPrecision)}"`:'';
  if(area)parts.push(`<g${areaTransform}>`);
  let vectorTransform:string|null=null;
  const closeVectors=()=>{if(vectorTransform!==null){parts.push('</g>');vectorTransform=null;}};
  let inkStyle='';
  const closeInk=()=>{if(inkStyle){parts.push('</g>');inkStyle='';}};
  const grid=data.grid.enabled&&data.grid.save
    ?`<g data-phaint-layer="grid"${areaTransform}>${gridSvg(area?.bounds??{minX:x,minY:y,maxX:x+width,maxY:y+height},data.grid.step,`${prefix}grid`,data.exportOptions?.grid==='paths')}</g>\n`:'';
  let openGroups:readonly string[]=[];
  const setGroups=(groups:readonly string[])=>{
    let common=0;
    while(common<openGroups.length&&common<groups.length&&openGroups[common]===groups[common])common++;
    if(common===openGroups.length&&common===groups.length)return;
    closeVectors();closeInk();
    parts.push('</g>'.repeat(openGroups.length-common),'<g>'.repeat(groups.length-common));
    openGroups=groups;
  };
  // Дополнительное объединение отпечатков ограничено по объёму работы:
  // на очень больших листах запись остальных штрихов остаётся линейной.
  let remainingSegments=500000;
  for (const o of [...data.objects].sort((a,b) => a.z-b.z)) {
    if(o.groups||openGroups.length)setGroups(o.groups??[]);
    if(o.kind!=='vector')closeVectors();
    if(ink&&o.kind==='stroke'&&!o.shape&&!o.marker){
      const {d,width,units,world,pad}=ink(o);
      if(!d)continue;
      const color=esc(o.color);
      const paint=width===undefined?`fill="${color}"`:`fill="none" stroke="${color}" stroke-linecap="round" stroke-linejoin="round"`;
      const weight=width===undefined?'':` stroke-width="${Number((width*units).toFixed(6))||width*units}"`;
      const local=units===1?'':` transform="scale(${1/units})"`;
      if(world){
        // Общие атрибуты только соседних путей. Заливки штрихов не объединяются.
        const uniform=options.inkMode==='uniform',style=paint+(uniform?weight:'')+local;
        if(style!==inkStyle){closeInk();parts.push(`<g ${style}>`);inkStyle=style;}
        parts.push(`<path${uniform?'':weight} d="${d}"/>`);
      }else{
        closeInk();
        const pose=o.matrix?transform(objectMatrix(o)):`translate(${o.ox} ${o.oy})`;
        const path=`<path ${paint}${weight}${local} d="${d}"/>`;
        const b=strokeBBox(0,0,o.pts);
        const body=erase(path,b.maxX-b.minX+2*pad,b.maxY-b.minY+2*pad,flatErasures(o.erasures),`${prefix}mask-${o.id}`,b.minX-pad,b.minY-pad,matrixScale(o.matrix));
        parts.push(`<g${o.opacity===undefined?'':` opacity="${o.opacity}"`} transform="${pose}">${clippedSvg(body,o,`${prefix}clip-${o.id}`)}</g>`);
      }
      continue;
    }
    closeInk();
    if (o.kind === 'stroke') {
      const scale=matrixScale(o.matrix)||1,digits=Math.min(8,precision+Math.max(0,Math.ceil(Math.log10(scale))));
      const tolerance=options.tolerance;
      // Степень потерь задаётся в единицах экспорта, независимо от матрицы объекта.
      const loops=strokeLoops(o);
      // Точные отсчёты остаются в metadata. Видимый путь D/F записываем
      // в тысячных долях, без десятичной точки у каждой координаты.
      const workingInk=!data.exportOptions&&!data.rasterOutput&&o.brush==='round'&&!o.shape&&!o.marker&&digits===3;
      const units=workingInk?1000:1;
      let d=tolerance?compactContours(loops,tolerance/scale,digits,loopsToSvg,o.pts,options.compactThin,contourDetailLoss(tolerance)):loopsToSvg(loops,digits,units);
      if(!tolerance&&!data.rasterOutput&&!o.shape&&!o.marker){
        const segments=workingInk&&loops.length>1&&!o.dash?loops.reduce((n,p)=>n+p.length/2,0):0;
        const merge=segments>0&&segments<=remainingSegments;
        if(merge)remainingSegments-=segments;
        if(merge||retracesInk(o.pts)){
          const boundary=inkBoundary(loops,scale,loopsToSvg,merge ? .01 : .001,units);
          if(boundary&&boundary.length<d.length)d=boundary;
        }
      }
      const local=workingInk?' scale(.001)':'';
      const pose=o.matrix?transform(objectMatrix(o),exportPrecision):`translate(${position(o.ox,exportPrecision)} ${position(o.oy,exportPrecision)})`;
      const path=`<path fill="${esc(o.color)}" d="${d}"`;
      if(!o.clip&&!o.erasures?.length&&!o.marker&&o.opacity===undefined){
        parts.push(`${path} transform="${pose}${local}"/>`);
        continue;
      }
      const b=makeStroke(o.id,o.z,0,0,o.pts,o.color).bbox;
      const body=erase(path+(workingInk?' transform="scale(.001)"/>':'/>'),b.maxX-b.minX,b.maxY-b.minY,flatErasures(o.erasures),`${prefix}mask-${o.id}`,b.minX,b.minY,scale);
      parts.push(`<g${o.opacity===undefined?'':` opacity="${o.opacity}"`}${o.marker?multiplyStyle:''} transform="${pose}">${clippedSvg(body,o,`${prefix}clip-${o.id}`)}</g>`);
    } else if(o.kind==='vector') {
      const matrix=transform(objectMatrix(o),exportPrecision);
      if(vectorTransform!==matrix){closeVectors();parts.push(`<g transform="${matrix}">`);vectorTransform=matrix;}
      // Маска/clip изолируют свой фон: multiply применяется снаружи, уже после обрезки.
      const wrap=o.multiply&&(o.clip||o.erasures?.length);
      const d=o.marker&&compactMarker?compactMarker(o.d,matrixScale(o.matrix)||1,options.tolerance,precision):o.d;
      // Только у экспортной копии с потерями точная граница для правки отличается от видимой.
      const visiblePath=esc(compactPath(d));
      if(mode==='document'&&d!==o.d){
        const exact=esc(compactPath(o.d));
        preciseMarkers.set(o.id,exact);precisePathBytes+=exact.length-visiblePath.length;
      }
      const id=mode==='export'?'':` id="${prefix}${o.id}"`;
      const asset=`<path${id} d="${visiblePath}"${vectorAttributes(o)}${o.multiply&&!wrap?multiplyStyle:''}/>`;
      const b=o.bounds;
      const body=erase(asset,b.maxX-b.minX,b.maxY-b.minY,flatErasures(o.erasures),`${prefix}mask-${o.id}`,b.minX,b.minY,matrixScale(o.matrix));
      const clipped=clippedSvg(body,o,`${prefix}clip-${o.id}`);
      parts.push(wrap?`<g${multiplyStyle}>${clipped}</g>`:clipped);
    } else {
      // Самостоятельный SVG остаётся SVG: никакой растеризации при записи.
      const source=o.kind==='svg'&&data.exportOptions?.vectorMasks&&/<mask\b/.test(o.source)
        ?(await import('./svg-optimize.ts')).vectorizeEraserMasks(o.source,matrixScale(o.matrix)):o.source;
      const owner=o.kind==='image'?images.get(o.source):undefined;
      let asset:string;
      if(owner)asset=`<use width="${o.width}" height="${o.height}" ${href}="#${prefix}image-${owner.id}"/>`;
      else{
        const content=o.kind==='image'
          ? imageMarkup(o.width,o.height,href,o.source,data.imageLayers?.get(o.id))
          : isPdfPage(o) ? pdfPageSvgVersion(source,version) : source;
        asset=assetMarkup(o.id,content);
      }
      const body=erase(asset,o.width,o.height,flatErasures(o.erasures),`${prefix}mask-${o.id}`,0,0,matrixScale(o.matrix));
      parts.push(`<g${o.kind==='svg'&&o.multiply?multiplyStyle:''} transform="${o.matrix?transform(objectMatrix(o),exportPrecision):`translate(${position(o.ox,exportPrecision)} ${position(o.oy,exportPrecision)})`}">${clippedSvg(body,o,`${prefix}clip-${o.id}`)}</g>`);
    }
  }
  closeVectors();closeInk();
  setGroups([]);
  if(area)parts.push('</g>');
  const background=data.whiteBackground
    ?`<rect data-phaint-layer="background" x="${x}" y="${y}" width="${width}" height="${height}" fill="#fff"/>\n`:'';
  return {head,underlay:background+grid,body:parts.join('\n')+'\n</svg>\n',prefix,data,images,preciseMarkers,precisePathBytes};
}

async function packMetadata(payload:string):Promise<string> {
  const plain='"data":'+payload.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  // Внешние контуры не дублируются. Повторяющиеся свойства пути сжимаются только в metadata;
  // видимые пути остаются обычным SVG, пригодным для любого редактора.
  if(payload.length>4096){
    const stream=new Blob([payload]).stream().pipeThrough(new CompressionStream('deflate'));
    const encoded=base64(new Uint8Array(await new Response(stream).arrayBuffer()));
    const packed=`"encoding":"deflate-base64","data":"${encoded}"`;
    if(packed.length<plain.length||packed.length<utf8Size(plain))return packed;
  }
  return plain;
}

export async function encodeSvg(data: DocumentData, metadataEnabled=true, precision=3): Promise<string> {
  const {head,underlay,body,prefix,data:stored,images,preciseMarkers,precisePathBytes}=await svgArtwork(data,precision,metadataEnabled?'document':'export');
  let tail=underlay+body;
  if(!metadataEnabled)return head+tail;
  const axes=packedAxes(stored.objects);
  const metadata=async(markers?:Map<number,string>):Promise<string>=>{
    const packed=await packMetadata(metadataJson(stored,true,prefix,axes,images,markers));
    if(!axes.size)return packed;
    // У повторяющихся простых движений общий Deflate всего JSON иногда короче
    // отдельных потоков. Сравнение включает base64, XML и служебные поля.
    const plainAxes=await packMetadata(metadataJson(stored,true,prefix,undefined,images,markers));
    return utf8Size(packed)<utf8Size(plainAxes)?packed:plainAxes;
  };
  let payload=await metadata(preciseMarkers);
  if(preciseMarkers.size){
    // Уровень сжатия не должен увеличивать редактируемый SVG. Сравниваем байты
    // двух записей: одна рабочая граница или упрощённая с точной в сжатой metadata.
    const shared=await metadata();
    if(precisePathBytes+utf8Size(shared)<=utf8Size(payload)){
      payload=shared;
      tail=tail.replace(new RegExp(`(<path id="${prefix}(\\d+)" d=")[^"]*`,'g'),(path,start,id)=>
        preciseMarkers.has(Number(id))?start+preciseMarkers.get(Number(id)):path);
    }
  }
  const digest=await hash(head+tail);
  return head+`<metadata id="phaint-source">{"hash":"${digest}",${payload}}</metadata>\n`+tail;
}

/** null означает обычный SVG или SVG, который изменили во внешнем редакторе. */
export async function nativeSvgData(svg: string): Promise<DocumentData | null> {
  if(svg.length>MAX_FILE_BYTES)return null;
  const match = /<metadata id="phaint-source">([\s\S]*?)<\/metadata>\n/.exec(svg);
  if (!match) return null;
  try {
    const meta = object(JSON.parse(unesc(match[1])));
    const visible = svg.slice(0, match.index) + svg.slice(match.index + match[0].length);
    if (meta.hash !== await hash(visible)) return null;
    let payload=meta.data;
    if(meta.encoding==='deflate-base64'&&typeof payload==='string'){
      const bytes=fromBase64(payload);
      const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
      const decoder=new TextDecoder();let decoded='',length=0;
      for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>MAX_FILE_BYTES){await reader.cancel();return null;}decoded+=decoder.decode(value,{stream:true});}
      payload=JSON.parse(decoded+decoder.decode());
    }
    const data=object(payload);
    const prefix=data.vectorPrefix??'phaint-';
    if(typeof prefix!=='string'||!/^phaint\d*-$/.test(prefix))return null;
    const images=new Map<number,string>();
    let restoredBytes=0;
    // У пятен и импортированных контуров один видимый путь на объект.
    // Индексируем их за один проход по SVG даже в больших рисунках.
    const paths=new Map<number,string>();
    if(Array.isArray(data.objects)&&data.objects.some(o=>o?.kind==='vector'&&o.asset!==undefined)){
      for(const path of visible.matchAll(new RegExp(`<path id="${prefix}(\\d+)" d="([^"]*)"`,'g')))
        paths.set(Number(path[1]),path[2]);
    }
    // В metadata объекты идут в порядке документа, в рисунке — по z.
    // Индексируем начала вложений один раз, конец ищем от нужной метки.
    const starts=new Map<number,number>();
    if(Array.isArray(data.objects)&&data.objects.some(o=>o?.asset!==undefined&&!paths.has(o.asset))){
      for(const match of visible.matchAll(/<!--phaint-asset-([1-9]\d{0,15})-->/g)){
        const id=Number(match[1]);
        if(!starts.has(id))starts.set(id,match.index+match[0].length);
      }
    }
    if(Array.isArray(data.objects)) for(const value of data.objects) {
      const o=object(value);
      if(o.asset===undefined) continue;
      const id=finite(o.asset,1,Number.MAX_SAFE_INTEGER-1);
      if(o.kind==='image'&&images.has(id)){o.source=images.get(id);continue;}
      if(o.kind==='vector'&&paths.has(id)){o.d=unesc(paths.get(id)!);continue;}
      const at=starts.get(id);
      if(at===undefined)return null;
      const until=visible.indexOf(`<!--phaint-end-${id}-->`,at);
      if(until<0)return null;
      const content=visible.slice(at,until);
      if(o.kind==='vector')o.d=unesc(/ d="([^"]*)"/.exec(content)?.[1]??'');
      else if(o.kind==='image'&&data.version===20&&content.includes('<svg ')){
        const source=await flattenLayers(content);
        restoredBytes+=source.length;
        if(restoredBytes>MAX_FILE_BYTES)return null;
        o.source=source;
      }
      else o.source=o.kind==='image' ? /href="([^"]+)"/.exec(content)?.[1] : content;
      if(o.kind==='image'&&typeof o.source==='string')images.set(id,o.source);
    }
    return readDocument(data);
  } catch {
    // Даже без служебных данных видимое векторное изображение можно открыть.
    return null;
  }
}
