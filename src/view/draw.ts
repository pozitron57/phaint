// Отрисовка объектов документа в Canvas 2D.
// Контур штриха строится один раз на объект и хранится, пока жив сам объект.
// Маркер заливается один раз с multiply; маска вырезает прозрачность до общего наложения.
import { abortable, cancellationPoint, checkCancelled } from '../core/cancel.ts';
import { forEachErasure } from '../core/erasures.ts';
import { matBBox, matInvert, matMul, type Mat } from '../core/geom.ts';
import { type Loops } from '../core/outline.ts';
import { strokeLoops } from '../core/shapes.ts';
import { objectMatrix } from '../core/transform.ts';
import type { PdfPageRef } from '../files/pdf-types.ts';
import { isPdfPage, usesMultiply, type ImageObj, type Obj, type StrokeObj, type SvgObj, type VectorObj } from '../core/types.ts';

type Context2D=CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D;
let scratch: HTMLCanvasElement|OffscreenCanvas|null = null;
// Для сплошной ручки D контур полностью задаётся неизменяемой осью с ширинами.
// При переносе большой группы нет нужды переписывать кэш каждого штриха.
function roundInk(o:StrokeObj): boolean {
  return o.brush==='round' && !o.shape && !o.dash && o.nibAngle===undefined;
}
export function inheritImage(from: Obj, to: Obj): void {
  if(to.kind==='stroke'&&roundInk(to))return;
  const image=images.get(from);
  if(image&&'source' in from&&'source' in to&&from.source===to.source)images.set(to,image);
  // Маска и перенос не меняют сам путь. Не разбираем заново длинный d при каждом отсчёте ластика.
  const samePath=from.kind==='vector'&&to.kind==='vector'&&from.d===to.d
    ||from.kind==='stroke'&&to.kind==='stroke'&&from.pts===to.pts&&from.shape===to.shape&&from.dash===to.dash
      &&from.brush===to.brush&&from.nibAngle===to.nibAngle&&from.nibAspect===to.nibAspect;
  const path=paths.get(from);if(samePath&&path)paths.set(to,path);
}
const paths = new WeakMap<Obj | Float32Array, Path2D>();
// До окончания decode перенос и Undo/Redo разделяют тот же ресурс со всеми версиями объекта.
type ImageResource={image?:HTMLImageElement|ImageBitmap};
const images = new WeakMap<Obj, ImageResource>();

/** У вставленной картинки размер на холсте может отличаться от исходного в пикселях. */
export function imagePixelSize(o:ImageObj|SvgObj) {
  const image=images.get(o)?.image;
  if(!image)return;
  return 'naturalWidth' in image ? {width:image.naturalWidth,height:image.naturalHeight}
    : {width:image.width,height:image.height};
}
const pdfImages=new WeakMap<PdfPageRef,ImageBitmap>();
export function setPdfImage(page:PdfPageRef,image:ImageBitmap|null):void {if(image)pdfImages.set(page,image);else pdfImages.delete(page);}

/** Собственная копия ресурса для оценки PNG/JPG в Worker. Учитываем и
 * SVG-фрагменты, которые нельзя декодировать в Worker через createImageBitmap. */
export async function previewBitmap(o:ImageObj|SvgObj,scale:number):Promise<ImageBitmap|undefined>{
  const image=images.get(o)?.image;
  if(!image)return;
  const size=imagePixelSize(o)!;
  const width=Math.max(1,Math.round(size.width*scale)),height=Math.max(1,Math.round(size.height*scale));
  if(o.kind==='image'||image instanceof ImageBitmap)
    return createImageBitmap(image,scale<1?{resizeWidth:width,resizeHeight:height}:{});
  const canvas=new OffscreenCanvas(width,height);
  canvas.getContext('2d')!.drawImage(image,0,0,width,height);
  return canvas.transferToImageBitmap();
}

export function setPreviewBitmap(o:ImageObj|SvgObj,image:ImageBitmap):void {images.set(o,{image});}

async function decodeImage(o: SvgObj | ImageObj, density: number, signal?: AbortSignal): Promise<void> {
  let source=o.source;
  if(o.kind==='svg'&&isPdfPage(o)){
    // SVG остаётся в документе векторным; миниатюра для плиток ограничена как при открытии PDF.
    const scale=Math.min(density,Math.sqrt(1000000/(o.width*o.height)));
    source=source.replace(/<svg\b([^>]*)>/,(_,a:string)=>`<svg${a.replace(/\s(?:width|height)="[^"]*"/g,'')} width="${Math.max(1,Math.ceil(o.width*scale))}" height="${Math.max(1,Math.ceil(o.height*scale))}">`);
  }
  // У короткой подписи или значка встроенный URL обходится без отдельного запроса к хранилищу Blob.
  const url = o.kind==='image' ? source : source.length<=8192
    ? 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(source)
    : URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' }));
  const img = new Image();
  try {
    img.src=url;await abortable(img.decode(),signal);
    const image=o.kind==='svg'&&isPdfPage(o)?await createImageBitmap(img):img;
    if(signal?.aborted&&image instanceof ImageBitmap)image.close();
    checkCancelled(signal);
    const resource=images.get(o)??{};
    resource.image=image;images.set(o,resource);
  } finally { if(signal?.aborted)img.src='';if(url.startsWith('blob:')) URL.revokeObjectURL(url); }
}

/** Мелкие SVG-фрагменты декодируем совместно до показа документа. Растры и страницы PDF — по одному. */
export async function prepareObjects(objects: readonly Obj[], signal?: AbortSignal): Promise<void> {
  const area=objects.filter(isPdfPage).reduce((sum,o)=>sum+o.width*o.height,0);
  const density=Math.min(1,Math.sqrt(16000000/area));
  const batch: (SvgObj | ImageObj)[] = [];
  const maxPixels=4_000_000;
  let pixels=0;
  const decodeBatch=async()=>{
    checkCancelled(signal);
    const results=await Promise.allSettled(batch.map(o=>decodeImage(o,density,signal)));
    for(const result of results)if(result.status==='rejected')throw result.reason;
    batch.length=0;pixels=0;
  };
  for(let i=0;i<objects.length;i++){
    if(i%256===0)await cancellationPoint(signal);
    const o=objects[i];
    if(o.kind==='stroke'||o.kind==='vector'||images.get(o)?.image)continue;
    const size=o.kind==='svg'&&!o.pdfPage?o.width*o.height:maxPixels;
    if(batch.length&&(batch.length>=8||pixels+size>maxPixels))await decodeBatch();
    batch.push(o);pixels+=size;
  }
  if(batch.length)await decodeBatch();
}

/** Открытие и вставка готовят картинки заранее. После правки SVG документ меняется синхронно. */
export function newSvgResources(objects:readonly Obj[]):SvgObj[] {
  const missing:SvgObj[]=[];
  for(const o of objects)if(o.kind==='svg'&&!o.pdfPage&&!images.has(o)){
    images.set(o,{});missing.push(o);
  }
  return missing;
}

/** Петли контура → путь. Кривая идёт через середины рёбер, вершины — контрольные точки. */
export function loopsToPath(loops: Loops): Path2D {
  const path = new Path2D();
  for (const p of loops) {
    const n = p.length >> 1;
    if (n < 3) continue;
    let x = p[0];
    let y = p[1];
    path.moveTo((p[2 * n - 2] + x) / 2, (p[2 * n - 1] + y) / 2);
    for (let i = 0; i < n; i++) {
      const j = i + 1 < n ? i + 1 : 0;
      const nx = p[2 * j];
      const ny = p[2 * j + 1];
      path.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
      x = nx;
      y = ny;
    }
    path.closePath();
  }
  return path;
}

export function objPath(o: StrokeObj): Path2D {
  const key=roundInk(o)?o.pts:o;
  let path = paths.get(key);
  if (!path) {
    path = loopsToPath(strokeLoops(o));
    paths.set(key, path);
  }
  return path;
}

/**
 * Нарисовать объект. D — линейная часть «мир → устройство», (ex, ey) — сдвиг в пикселях:
 * устройство = D · objectMatrix(o) · локальная точка + (ex, ey).
 */
export function vectorPath(o: VectorObj):Path2D {
  let path=paths.get(o);if(!path){path=new Path2D(o.d);paths.set(o,path);}return path;
}
export function drawObj(ctx: Context2D, o: Obj, D: Mat, ex: number, ey: number, pickImageBounds=false): void {
  const m=matMul({...D,e:ex,f:ey},objectMatrix(o));
  ctx.setTransform(m.a,m.b,m.c,m.d,m.e,m.f);
  ctx.save();
  if(o.clip){ctx.beginPath();o.clip.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.clip();}
  if(o.kind==='stroke'||o.kind==='vector')ctx.globalAlpha=o.opacity??1;
  if(usesMultiply(o))ctx.globalCompositeOperation='multiply';
  const draw=(g:Context2D)=>{
    if(o.kind==='stroke'){g.fillStyle=o.color;g.fill(objPath(o));}
    else if(o.kind==='vector'){
      g.save();const path=vectorPath(o);
      if(o.fill!=='none'){g.fillStyle=o.fill;g.fill(path,o.fillRule);}
      if(o.stroke!=='none'&&o.strokeWidth>0){g.strokeStyle=o.stroke;g.lineWidth=o.strokeWidth;g.lineCap=o.linecap;g.lineJoin=o.linejoin;g.stroke(path);}
      g.restore();
    } else if(pickImageBounds&&(o.kind==='image'||isPdfPage(o))){
      // В X выбираются и прозрачные поля PNG. Маска ластика и обрезка действуют как на холсте.
      g.fillStyle='#000';g.fillRect(0,0,o.width,o.height);
    } else {const img=(isPdfPage(o)?pdfImages.get(o.pdfPage):undefined)??images.get(o)?.image;if(img)g.drawImage(img,0,0,o.width,o.height);}
  };
  if(o.erasures?.length){
    const c=scratch??=typeof document==='undefined'?new OffscreenCanvas(1,1):document.createElement('canvas');
    if(c.width!==ctx.canvas.width||c.height!==ctx.canvas.height){c.width=ctx.canvas.width;c.height=ctx.canvas.height;}
    const g=c.getContext('2d',{willReadFrequently:true})!;
    g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,c.width,c.height);g.setTransform(ctx.getTransform());draw(g);
    g.globalCompositeOperation='destination-out';g.fillStyle='black';g.strokeStyle='black';g.lineCap='round';
    // У плитки, участка под ластиком и проверки попадания свой маленький холст.
    // Два пикселя по краям оставляем для сглаживания при любом масштабе.
    const local='blocks' in o.erasures&&m.a*m.d!==m.b*m.c
      ?matBBox(matInvert(m),{minX:-2,minY:-2,maxX:c.width+2,maxY:c.height+2}):undefined;
    forEachErasure(o.erasures,mark=>{
      const [x,y,u,v,r,a,b,c,d,e,f]=mark;
      g.save();if(mark.length===11)g.transform(a,b,c,d,e,f);g.beginPath();
      if(x===u&&y===v){g.arc(x,y,r,0,Math.PI*2);g.fill();}
      else{g.moveTo(x,y);g.lineTo(u,v);g.lineWidth=2*r;g.stroke();}
      g.restore();
    },local);
    g.globalCompositeOperation='source-over';ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(c,0,0);ctx.restore();
  }else draw(ctx);
  ctx.restore();
}
