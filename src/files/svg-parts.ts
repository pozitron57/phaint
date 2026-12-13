// Разбираем внешний SVG по объектам: простая геометрия — контуры, остальное — фрагменты SVG.
// Групповая прозрачность/обрезка сохраняют группу. Multiply накладывается на нижние объекты холста.
import type { Obj, VectorObj } from '../core/types.ts';
import { matBBox, type Mat, type Pt } from '../core/geom.ts';
import { boxPolygon, intersectClip } from '../core/clip.ts';
import { clipPdfPart, pdfImagePart, pdfRectClip, pdfTextGroups } from './pdf-parts.ts';
import { cancellationPoint } from '../core/cancel.ts';
import { svgFragment } from './svg-fragment.ts';

const SHAPES=['path','rect','circle','ellipse','line','polyline','polygon'];
const RESOURCES=['defs','style','title','desc','metadata'];

export async function svgParts(root:SVGSVGElement,ox:number,oy:number,signal?:AbortSignal,pdfPage=false):Promise<Obj[]|null> {
  // Извлечение меняет контекст CSS-селекторов и геометрии, заданной через CSS.
  if(root.querySelector('style'))return null;
  const textGroups=pdfPage?await pdfTextGroups(root,signal):undefined;
  const host=document.createElement('div');
  // SVG не должен стоять на текстовой базовой линии: у маленьких страниц это даёт
  // лишний сдвиг в getScreenCTM, который затем увеличивается вместе с рисунком.
  host.style.cssText='position:fixed;left:0;top:0;display:grid;opacity:0;pointer-events:none;z-index:-1';
  host.append(root);document.body.append(host);
  try{
    // Плитки поддерживают обычное наложение и multiply. Для других режимов и
    // фильтров с неограниченной областью сохраняем исходный контекст.
    const blendParents=new Set<Element>();
    let count=0;
    for(const e of [root,...root.querySelectorAll('*')]){
      if(++count%512===0)await cancellationPoint(signal);
      const s=getComputedStyle(e);
      if(s.filter!=='none'||(s.mixBlendMode!=='normal'&&s.mixBlendMode!=='multiply'))return null;
      if(s.mixBlendMode==='multiply'){
        for(let p=e.parentElement;p&&p!==host&&!blendParents.has(p);p=p.parentElement)blendParents.add(p);
      }
    }
    const out:Obj[]=[];
    const pageClip=pdfPage?boxPolygon({minX:0,minY:0,maxX:root.width.baseVal.value,maxY:root.height.baseVal.value}):undefined;
    const pending:Array<{element:Element;clip?:Pt[]}>=[{element:root,clip:pageClip}];
    while(pending.length){
      const {element:e,clip}=pending.pop()!;
      if(++count%512===0)await cancellationPoint(signal);
      if(RESOURCES.includes(e.localName))continue;
      const s=getComputedStyle(e);
      if(s.display==='none')continue;
      const multiply=s.mixBlendMode==='multiply';
      const container=e===root||e.localName==='g';
      const isolated=s.isolation==='isolate'&&blendParents.has(e);
      if(container&&!multiply&&!isolated&&Number(s.opacity)===1&&s.maskImage==='none'){
        const rect=clip&&s.clipPath!=='none'&&e instanceof SVGGraphicsElement?pdfRectClip(root,e):undefined;
        if(rect||s.clipPath==='none'){
          const nextClip=rect&&clip?intersectClip(clip,rect):clip;
          if(!nextClip||nextClip.length>=3){
            for(let child=e.lastElementChild;child;child=child.previousElementSibling)pending.push({element:child,clip:nextClip});
          }
          continue;
        }
      }
      // У текста и use потомок может снова включить visibility, поэтому такой
      // фрагмент сохраняем целиком; простая скрытая фигура ничего не рисует.
      if(s.visibility!=='visible'&&SHAPES.includes(e.localName))continue;
      if(!(e instanceof SVGGraphicsElement))return null;
      const id=out.length+1;
      const vector=vectorPart(e,s,id,ox,oy);
      const o=vector??(pdfPage?pdfImagePart(e,s,id):null)??svgFragment(root,e,id,ox,oy);
      if(!o)return null;
      const b=o.bbox;
      // Подложка закрывает страницу до углов. У скруглённого rect в пути есть дуги A.
      const whitePage=out.length===0&&vector&&!multiply&&Number(s.opacity)===1&&s.stroke==='none'
        &&e.localName==='rect'&&!vector.d.includes('A')&&s.fill==='rgb(255, 255, 255)'
        &&b.minX<=ox+.01&&b.minY<=oy+.01&&b.maxX>=ox+root.width.baseVal.value-.01&&b.maxY>=oy+root.height.baseVal.value-.01;
      const visible=clip?clipPdfPart(o,clip):o;
      if(!visible)continue;
      const group=textGroups?.get(e);
      out.push({...visible,...(whitePage?{background:true}:{}),...(multiply?{multiply:true}:{}),...(group?{groups:[group]}:{})});
    }
    return out;
  }finally{host.remove();}
}

/** Скруглённая клавиша остаётся одним путём. Для относительных радиусов сохраняем SVG-фрагмент. */
function rectPath(box: DOMRect, style: CSSStyleDeclaration): string | null {
  const {x,y,width,height}=box;
  if(width<=0||height<=0)return null;
  const radius=(axis:'rx'|'ry')=>{
    const value=style.getPropertyValue(axis);
    if(value==='auto')return null;
    return value.endsWith('px')?Number(value.slice(0,-2)):NaN;
  };
  const horizontal=radius('rx'),vertical=radius('ry');
  const rx=Math.min(horizontal??vertical??0,width/2),ry=Math.min(vertical??horizontal??0,height/2);
  if(!Number.isFinite(rx)||!Number.isFinite(ry))return null;
  if(!rx||!ry)return `M${x} ${y}h${width}v${height}h${-width}Z`;
  const right=x+width,bottom=y+height,arc=`A${rx} ${ry} 0 0 1 `;
  return `M${x+rx} ${y}H${right-rx}${arc}${right} ${y+ry}V${bottom-ry}${arc}${right-rx} ${bottom}`
    +`H${x+rx}${arc}${x} ${bottom-ry}V${y+ry}${arc}${x+rx} ${y}Z`;
}

function vectorPart(e:SVGGraphicsElement,s:CSSStyleDeclaration,id:number,ox:number,oy:number):VectorObj|null {
  if(!SHAPES.includes(e.localName)||s.clipPath!=='none'||s.maskImage!=='none')return null;
  if(s.fill.includes('url(')||s.stroke.includes('url(')||s.strokeDasharray!=='none')return null;
  if(Number(s.fillOpacity)!==1||Number(s.strokeOpacity)!==1||s.vectorEffect!=='none'||s.markerStart!=='none'||s.markerMid!=='none'||s.markerEnd!=='none')return null;
  // Заливка и обводка одного элемента смешиваются с фоном один раз, как единый фрагмент.
  if(((Number(s.opacity)!==1||s.mixBlendMode==='multiply')&&s.fill!=='none'&&s.stroke!=='none')||(s.stroke!=='none'&&s.strokeLinejoin==='miter'&&Number(s.strokeMiterlimit)!==4)||s.paintOrder!=='normal')return null;
  if(![s.fill,s.stroke].every(c=>/^(none|transparent|rgba?\([\d\s.,%]+\))$/.test(c)))return null;
  const b=e.getBBox(),ctm=e.getScreenCTM();if(!ctm)return null;
  const matrix:Mat={a:ctm.a,b:ctm.b,c:ctm.c,d:ctm.d,e:ctm.e,f:ctm.f};
  let d=e.getAttribute('d')??'';
  const n=(name:string)=>{const value=(e as unknown as Record<string,{baseVal?:SVGLength}>)[name];return value?.baseVal?.value??Number(e.getAttribute(name)??0);};
  if(e.localName==='rect'){
    d=rectPath(b,s)??'';
  }else if(e.localName==='circle'||e.localName==='ellipse'){
    const x=n('cx'),y=n('cy'),rx=e.localName==='circle'?n('r'):n('rx'),ry=e.localName==='circle'?n('r'):n('ry');
    d=`M${x-rx} ${y}a${rx} ${ry} 0 1 0 ${2*rx} 0a${rx} ${ry} 0 1 0 ${-2*rx} 0Z`;
  }else if(e.localName==='line')d=`M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`;
  else if(e.localName==='polyline'||e.localName==='polygon')d=`M${e.getAttribute('points')??''}${e.localName==='polygon'?'Z':''}`;
  if(!d)return null;
  const sw=parseFloat(s.strokeWidth)||0,pad=s.stroke==='none'?0:sw*2;
  // Рамка округляется только наружу; геометрия d остаётся точной.
  const bounds={minX:Math.floor((b.x-pad)*100)/100,minY:Math.floor((b.y-pad)*100)/100,maxX:Math.ceil((b.x+b.width+pad)*100)/100,maxY:Math.ceil((b.y+b.height+pad)*100)/100};
  const bbox=matBBox({...matrix,e:matrix.e+ox,f:matrix.f+oy},bounds);
  return {kind:'vector',id,z:id,ox,oy,matrix,d,fill:s.fill,stroke:s.stroke,strokeWidth:sw,
    fillRule:s.fillRule==='evenodd'?'evenodd':'nonzero',linecap:s.strokeLinecap as CanvasLineCap,linejoin:s.strokeLinejoin as CanvasLineJoin,
    opacity:Number(s.opacity),bounds,bbox};
}
