// Импорт SVG без выполнения кода и сетевых загрузок. Простые пути становятся отдельными контурами.
// Текст, градиенты и встроенные картинки сохраняются отдельными векторными фрагментами.
// Зависимые эффекты и неподдерживаемые стили остаются в едином исходном SVG.
// Изменённый во внешнем редакторе SVG никогда не заменяется устаревшими данными пера.
// Внешняя страница вписывается по ширине при масштабе холста 1: клетки и перо как на пустом.
import { t } from '../core/language.ts';
import { cancellationPoint, checkCancelled } from '../core/cancel.ts';
import { transformObject } from '../core/transform.ts';
import { svgParts } from './svg-parts.ts';
import { importFit } from './import-fit.ts';
import { takeExportGrid } from './grid-svg.ts';
import { SCALE_MIN, SCALE_MAX } from '../view/viewport.ts';
import { makeSvg, type Obj } from '../core/types.ts';
import type { DocumentData } from './codec.ts';
import { MAX_FILE_BYTES } from './codec.ts';
import type { GridSettings } from '../core/settings.ts';
import type { DocumentWorker } from './worker-client.ts';

const NS = 'http://www.w3.org/2000/svg';
const length = (s: string | null, fallback: number): number => {
  if (!s) return fallback;
  const m = /^\s*([\d.eE+-]+)\s*(px|pt|pc|mm|cm|in)?\s*$/.exec(s);
  if (!m) return fallback;
  return Number(m[1]) * ({ px: 1, pt: 96/72, pc: 16, mm: 96/25.4, cm: 96/2.54, in: 96 }[m[2] ?? 'px'] ?? 1);
};

/** Внешние правки подложки (цвет, геометрия, обводка) остаются частью рисунка. */
function takeWhiteBackground(root:Element,viewBox:number[]):boolean {
  const rect=root.firstElementChild;
  if(!rect?.matches('rect[data-phaint-layer="background"][fill="#fff"]')||rect.hasChildNodes())return false;
  const dimensions=['x','y','width','height'];
  if(rect.attributes.length!==dimensions.length+2||!dimensions.every((name,i)=>{
    const value=rect.getAttribute(name);
    return !!value?.trim()&&Number(value)===viewBox[i];
  }))return false;
  rect.remove();
  return true;
}

export function sanitizeSvg(text:string,restorePage=false) {
  if (text.length > MAX_FILE_BYTES) throw new Error(t('error.svgLimit'));
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const comments=doc.createTreeWalker(doc,NodeFilter.SHOW_COMMENT);const removed:Node[]=[];
  while(comments.nextNode()) if(/^phaint-(asset|end)-/.test(comments.currentNode.textContent??''))removed.push(comments.currentNode);
  for(const node of removed)node.parentNode?.removeChild(node);
  const root = doc.documentElement;
  if (doc.querySelector('parsererror') || root.localName !== 'svg' || root.namespaceURI !== NS) throw new Error(t('error.svgXml'));
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (el !== root && (el.namespaceURI !== NS || ['metadata', 'script', 'foreignObject', 'animate', 'animateTransform', 'animateMotion', 'set'].includes(el.localName))) {
      el.remove();
      continue;
    }
    for (const attr of [...el.attributes]) {
      if (/^on/i.test(attr.localName)) { el.removeAttributeNode(attr); continue; }
      const value = attr.value.trim();
      if (attr.localName === 'href' && value && !value.startsWith('#') && !/^data:image\/(png|jpeg|webp|gif);base64,[\da-z+/=\s]+$/i.test(value)) {
        throw new Error(t('error.svgExternalFile'));
      }
      // MuPDF помечает глиф исходным символом, в том числе обратной косой чертой.
      if(attr.name!=='data-text')checkCss(value);
    }
    if (el.localName === 'style') checkCss(el.textContent ?? '');
  }
  const vb = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
  let x = 0, y = 0;
  let vbWidth = 300, vbHeight = 150;
  if (vb) {
    if (vb.length !== 4 || !vb.every(v => Number.isFinite(v) && Math.abs(v) <= 1e9) || vb[2] <= 0 || vb[3] <= 0) throw new Error(t('error.svgViewBox'));
    [x, y, vbWidth, vbHeight] = vb;
  }
  const width = length(root.getAttribute('width'), vbWidth), height = length(root.getAttribute('height'), vbHeight);
  if (![x, y, width, height].every(v => Number.isFinite(v) && Math.abs(v) <= 1e9) || width <= 0 || height <= 0) throw new Error(t('error.svgDimensions'));
  root.setAttribute('width', String(width));
  root.setAttribute('height', String(height));
  const viewBox=vb??[0,0,width,height];
  root.setAttribute('viewBox',viewBox.join(' '));
  root.removeAttribute('x'); root.removeAttribute('y');
  const whiteBackground=restorePage&&takeWhiteBackground(root,viewBox);
  const grid=restorePage&&(!vb||width===vbWidth&&height===vbHeight)?takeExportGrid(root):null;
  return { root:root as unknown as SVGSVGElement, source: new XMLSerializer().serializeToString(root), x, y, width, height, grid, whiteBackground };
}

function checkCss(value: string): void {
  const urls = [...value.matchAll(/url\(([^)]*)\)/gi)];
  if (/@import|@font-face|\\/i.test(value) || urls.some(m => !m[1].trim().replace(/^['"]|['"]$/g, '').startsWith('#'))) {
    throw new Error(t('error.svgExternalResources'));
  }
}

/** В рабочих SVG и резервных копиях проверяем встроенные фрагменты до замены документа. */
export async function sanitizeSvgObjects(objects: Obj[], signal?: AbortSignal): Promise<void> {
  checkCancelled(signal);
  let deadline=performance.now()+8;
  for(let i=0;i<objects.length;i++){
    const o=objects[i];if(o.kind!=='svg')continue;
    if(performance.now()>=deadline){
      await cancellationPoint(signal);deadline=performance.now()+8;
    }
    objects[i]={...o,source:sanitizeSvg(o.source).source};
  }
}

export async function openSvg(text: string, worker: DocumentWorker, grid: GridSettings, screenWidth: number, screenHeight: number, options:{signal?:AbortSignal;fitToWidth?:boolean}={}): Promise<DocumentData> {
  const {signal,fitToWidth=true}=options;
  const own = await worker.run<DocumentData | null>('native', text, signal);
  if (own) {
    // Даже данные metadata считаем входным файлом, а не доверенным кодом.
    await sanitizeSvgObjects(own.objects,signal);
    return own;
  }
  await cancellationPoint(signal);
  const svg = sanitizeSvg(text,true);
  await cancellationPoint(signal);
  const parts=await svgParts(svg.root,svg.x,svg.y,signal);
  const objects=parts&&(parts.length||svg.grid||svg.whiteBackground)?parts:[
    makeSvg(1,1,svg.x,svg.y,svg.width,svg.height,svg.source),
  ];
  const fit=importFit(svg.width,screenWidth,screenHeight);
  if(svg.grid||!fitToWidth){
    // У экспорта Phaint шаг и начало сетки заданы в исходных координатах. Вписываем
    // страницу видом. Буфер берёт только объекты, в их исходном размере.
    const scale=fitToWidth?Math.max(SCALE_MIN,Math.min(SCALE_MAX,fit.scale)):1;
    return {baseScale:1,objects,whiteBackground:svg.whiteBackground,grid:svg.grid??{...grid},view:{scale,rotSteps:0,x:svg.x+svg.width/2,
      y:svg.y+(fitToWidth?(screenHeight/2-30)/scale:svg.height/2)}};
  }
  // По 10% ширины окна с каждой стороны; высота не уменьшает длинную страницу.
  // Масштабируем объекты матрицей, сохраняя исходные пути и обычный шаг сетки.
  const scale=fit.scale;
  const matrix={a:scale,b:0,c:0,d:scale,e:-svg.x*scale,f:-svg.y*scale};
  return {
    baseScale:1,
    whiteBackground:svg.whiteBackground,
    objects:objects.map(o=>transformObject(o,matrix,false)),
    grid: { ...grid },
    // Начало страницы — в 30 px от верха, продолжение доступно прокруткой.
    view:fit.view,
  };
}
