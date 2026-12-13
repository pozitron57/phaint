// Особенности SVG, который MuPDF строит из PDF: отпечатки букв, изображения и обрезка.
import { boxPolygon, insideClip, intersectClip, polygonArea, withClipBounds } from '../core/clip.ts';
import { matApply, matInvert, type Pt } from '../core/geom.ts';
import { objectMatrix, transformObject } from '../core/transform.ts';
import { makeImage, type Obj } from '../core/types.ts';
import { cancellationPoint } from '../core/cancel.ts';

/** У соседних отпечатков одной строки сохраняем обычную группу Phaint.
 * Контур берём из встроенного шрифта, независимо от шрифтов компьютера. */
export async function pdfTextGroups(root:SVGSVGElement,signal?:AbortSignal):Promise<Map<Element,string>> {
  const groups=new Map<Element,string>();
  const definitions=new Map([...root.querySelectorAll('defs path[id]')].map(e=>[e.id,e]));
  let previous:Element|undefined,last:DOMMatrix|undefined,group='',count=0;
  for(const use of root.querySelectorAll<SVGUseElement>('use[data-text]')){
    if(++count%256===0)await cancellationPoint(signal);
    if(use.closest('defs'))continue;
    const ref=use.href.baseVal,target=definitions.get(ref.slice(1));
    const matrix=use.transform.baseVal.consolidate()?.matrix;
    if(!matrix||!target||!ref.startsWith('#')||use.hasAttribute('x')||use.hasAttribute('y')||
      [...target.attributes].some(a=>a.name!=='id'&&a.name!=='d'))continue;
    let sameLine=false;
    if(previous===use.previousElementSibling&&last&&last.a===matrix.a&&last.b===matrix.b&&last.c===matrix.c&&last.d===matrix.d){
      const step=matApply(matInvert(last),matrix.e,matrix.f);
      sameLine=Math.abs(step.y)<.12&&step.x>=-.1&&step.x<=1.6;
    }
    if(!sameLine)group=crypto.randomUUID();
    const path=target.cloneNode(false) as Element;path.removeAttribute('id');
    for(const a of use.attributes)if(a.localName!=='href')path.setAttributeNS(a.namespaceURI,a.name,a.value);
    use.replaceWith(path);groups.set(path,group);previous=path;last=matrix;
  }
  return groups;
}

/** MuPDF пишет прямоугольные clipPath одним замкнутым путём M H V H Z или M V H V Z.
 * Для произвольной обрезки оставляем исходную группу с её ресурсами. */
export function pdfRectClip(root:SVGSVGElement,group:SVGGraphicsElement):Pt[]|undefined {
  const ref=/^url\(#([^)]*)\)$/.exec(group.getAttribute('clip-path')??'');
  const clip=ref&&root.getElementById(ref[1]);
  if(!(clip instanceof SVGClipPathElement)||clip.childElementCount!==1||clip.getAttribute('clipPathUnits')==='objectBoundingBox')return;
  const path=clip.firstElementChild;
  if(!(path instanceof SVGPathElement)||clip.hasAttribute('clip-path')||path.hasAttribute('clip-path'))return;
  const p=path.getAttribute('d')?.match(/[MLHVZ]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?|\S/g);
  if(p?.length!==10||p[0]!=='M'||p[9]!=='Z')return;
  const horizontal=p[3]==='H'&&p[5]==='V'&&p[7]==='H'&&Number(p[8])===Number(p[1]);
  const vertical=p[3]==='V'&&p[5]==='H'&&p[7]==='V'&&Number(p[8])===Number(p[2]);
  if(!horizontal&&!vertical)return;
  let m=group.getScreenCTM();if(!m)return;
  for(const el of [clip,path]){
    const transform=el.transform.baseVal.consolidate();if(transform)m=m.multiply(transform.matrix);
  }
  const b=path.getBBox();
  return boxPolygon({minX:b.x,minY:b.y,maxX:b.x+b.width,maxY:b.y+b.height}).map(p=>matApply(m,p.x,p.y));
}

export function pdfImagePart(el:SVGGraphicsElement,style:CSSStyleDeclaration,id:number):Obj|null {
  if(!(el instanceof SVGImageElement)||style.visibility!=='visible'||style.opacity!=='1'||style.mixBlendMode!=='normal'||
    style.clipPath!=='none'||style.maskImage!=='none')return null;
  // MuPDF переносит base64 на новые строки. Рабочий SVG хранит канонический data URL.
  const source=el.href.baseVal.replace(/\s+/g,''),m=el.getScreenCTM();
  if(!m||!/^data:image\/(png|jpeg);base64,/.test(source))return null;
  const bounds=el.getBBox(),{a,b,c,d,e,f}=m;
  return transformObject(makeImage(id,id,bounds.x,bounds.y,bounds.width,bounds.height,source),{a,b,c,d,e,f},false);
}

export function clipPdfPart(o:Obj,clip:Pt[]):Obj|null {
  const bounds=boxPolygon(o.bbox);
  if(bounds.every(p=>insideClip(clip,p)))return o;
  const visible=intersectClip(bounds,clip);
  if(visible.length<3||Math.abs(polygonArea(visible))<1e-8)return null;
  const inverse=matInvert(objectMatrix(o));
  const local=visible.map(p=>matApply(inverse,p.x,p.y));
  return withClipBounds({...o,clip:local});
}
