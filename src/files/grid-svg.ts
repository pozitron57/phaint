// SVG хранит компактный шаблон. Для PDF — явные пути: Chromium растеризует pattern.
import { t } from '../core/language.ts';
import type { BBox } from '../core/geom.ts';
import type { GridSettings } from '../core/settings.ts';
export function gridSvg(b:BBox,step:number,id:string,paths=false):string {
  // Граница лежит на крайних линиях сетки. Внешняя половина обводки обрезается
  // краем SVG: внутри остаётся 0,75 вместо 0,5 у обычных линий.
  const frame=`<rect data-phaint-grid="true" x="${b.minX}" y="${b.minY}" width="${b.maxX-b.minX}" height="${b.maxY-b.minY}" fill="none" stroke="#9eafc9" stroke-width="1.5"/>`;
  if(paths){
    const x0=Math.ceil((b.minX-.25)/step),x1=Math.floor((b.maxX+.25)/step),y0=Math.ceil((b.minY-.25)/step),y1=Math.floor((b.maxY+.25)/step);
    if(![step,b.minX,b.minY,b.maxX,b.maxY].every(Number.isFinite)||step<=0||x1-x0+y1-y0>100000)throw new Error(t('error.pdfGridDensity'));
    const lines:string[]=[];
    for(let i=x0;i<=x1;i++)lines.push(`M${i*step} ${b.minY}V${b.maxY}`);
    for(let i=y0;i<=y1;i++)lines.push(`M${b.minX} ${i*step}H${b.maxX}`);
    return `<defs><clipPath id="${id}-clip"><rect x="${b.minX}" y="${b.minY}" width="${b.maxX-b.minX}" height="${b.maxY-b.minY}"/></clipPath></defs><path data-phaint-grid="true" clip-path="url(#${id}-clip)" d="${lines.join('')}" fill="none" stroke="#c9d5e6" stroke-width="0.5"/>${frame}`;
  }
  return `<defs><pattern id="${id}" patternUnits="userSpaceOnUse" width="${step}" height="${step}"><path d="M0 0H${step}V${step}H0Z" fill="none" stroke="#c9d5e6" stroke-width="0.5"/></pattern></defs><rect data-phaint-grid="true" x="${b.minX}" y="${b.minY}" width="${b.maxX-b.minX}" height="${b.maxY-b.minY}" fill="url(#${id})"/>${frame}`;
}

/** Извлекаем только помеченную сетку страницы Phaint. В прежних экспортах SVGO
 * превращал rect в path и менял id шаблона. Остальные заливки могут ссылаться на те же defs. */
export function takeExportGrid(root:Element):GridSettings|null {
  const layer=[...root.children].find(e=>e.localName==='g'&&e.getAttribute('data-phaint-layer')==='grid');
  const elements=[...(layer??root).children].filter(e=>e.getAttribute('data-phaint-grid')==='true');
  const valid=(step:number)=>Number.isFinite(step)&&step>=1&&step<=10000;
  if(!elements.length){
    const step=Number(root.getAttribute('data-phaint-step'));
    return !layer&&valid(step)?{step,enabled:false,save:true}:null;
  }
  if(layer?.hasAttribute('transform')||elements.some(e=>!['rect','path'].includes(e.localName)||e.hasAttribute('transform')))return null;
  const fill=elements.find(e=>e.getAttribute('fill')?.startsWith('url('));
  if(!fill||elements.some(e=>e!==fill&&e.getAttribute('fill')!=='none'))return null;
  const ref=/^url\(\s*['"]?#([^'"\s)]+)['"]?\s*\)$/.exec(fill.getAttribute('fill')!);
  const pattern=ref&&root.ownerDocument.getElementById(ref[1]);
  if(pattern?.localName!=='pattern'||pattern.getAttribute('patternUnits')!=='userSpaceOnUse'||pattern.hasAttribute('patternTransform')||
    Number(pattern.getAttribute('x'))!==0||Number(pattern.getAttribute('y'))!==0)return null;
  const step=Number(pattern.getAttribute('width'));
  if(!valid(step)||Number(pattern.getAttribute('height'))!==step)return null;
  for(const e of elements)e.remove();
  return {step,enabled:true,save:true};
}
