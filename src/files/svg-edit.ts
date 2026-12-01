// Правки цветов выполняются в SVG-разметке. Служебные краски масок, градиенты и растры сохраняются.
import type { SvgObj } from '../core/types.ts';
import { uniqueSvgIds } from './svg-fragment.ts';

const graphics='path,rect,circle,ellipse,line,polyline,polygon,text,tspan,textPath,use';
const resources='defs,clipPath,mask,pattern,marker,symbol,filter,linearGradient,radialGradient';
let probe:CanvasRenderingContext2D|undefined;

/** У SVG собственный каскад стилей. Корень в начале viewport нужен также для измерения букв. */
export function withSvgLayout<T>(object:SvgObj,read:(root:SVGSVGElement)=>T):T {
  const root=new DOMParser().parseFromString(object.source,'image/svg+xml').documentElement as unknown as SVGSVGElement;
  const host=document.createElement('div');
  host.style.cssText='all:initial;position:fixed;left:0;top:0;display:grid;opacity:0;pointer-events:none';
  host.attachShadow({mode:'closed'}).append(root);
  document.body.append(host);
  try{return read(root);}finally{host.remove();}
}

function normalized(paint:string):string {
  const ctx=probe??=document.createElement('canvas').getContext('2d')!;
  ctx.fillStyle=paint;
  return ctx.fillStyle;
}

function paintAlpha(color:string):number {
  const alpha=color.startsWith('rgba(')||color.includes('/')?/[,/]\s*([\d.]+)\s*\)$/.exec(color):null;
  return alpha?Number(alpha[1]):1;
}

/** Сохраняем прозрачность самой краски в дополнение к opacity фигуры, заливки или обводки. */
export function recoloredPaint(paint:string,color:string):string {
  if(paint===color||/^#[\da-f]{6}$/i.test(paint))return color;
  if(paint==='none'||!CSS.supports('color',paint))return paint;
  const before=normalized(paint),rgb=normalized(color);
  const alpha=paintAlpha(before);
  let next=rgb;
  if(alpha===0)return paint;
  if(alpha<1&&/^#[\da-f]{6}$/i.test(rgb)){
    const channels=[1,3,5].map(i=>parseInt(rgb.slice(i,i+2),16));
    next=`rgba(${channels.join(', ')}, ${alpha})`;
  }
  return before===normalized(next)?paint:next;
}

/** Чужой use или служебная маска может ссылаться на ту же фигуру или один из её путей. */
function privateDefinition(root:SVGSVGElement,target:Element,use:SVGUseElement):boolean {
  if(!target.closest('defs,symbol')||target.closest('mask,clipPath,pattern,marker,filter'))return false;
  const ids=new Set([target,...target.querySelectorAll('[id]')].map(e=>e.id).filter(Boolean));
  for(let parent:Element|null=target.parentElement;parent&&parent!==root;parent=parent.parentElement)if(parent.id)ids.add(parent.id);
  for(const node of root.querySelectorAll('*')){
    if(node===use||target.contains(node))continue;
    for(const a of node.attributes){
      if(a.localName==='href'&&ids.has(a.value.slice(1)))return false;
      for(const match of a.value.matchAll(/url\(\s*['"]?#([^)'"]+)['"]?\s*\)/g))if(ids.has(match[1]))return false;
    }
  }
  return true;
}

function svgPaints(root:SVGSVGElement,color?:string) {
  const result:{first:string|null;changed:boolean}={first:null,changed:false};
  const visiting=new Set<string>();
  const visit=(branch:Element):boolean=>{
    const walker=document.createTreeWalker(branch,NodeFilter.SHOW_ELEMENT,{
      acceptNode:el=>(el as Element).matches(resources)?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT,
    });
    const elements:Element[]=[branch];
    while(walker.nextNode())elements.push(walker.currentNode as Element);
    let changed=false;
    for(const el of elements){
      if(!(el instanceof SVGElement)||!el.matches(graphics))continue;
      const style=getComputedStyle(el);
      if(el instanceof SVGUseElement){
        const href=el.href.baseVal,target=root.getElementById(href.slice(1));
        if(!target||!href.startsWith('#')||visiting.has(href))continue;
        // Наследуем краски экземпляра use, включая fill="none" и currentColor.
        const host=document.createElementNS(root.namespaceURI,'g') as SVGGElement;
        for(const key of ['color','fill','stroke'] as const)host.style.setProperty(key,style[key]);
        const copy=target.cloneNode(true) as Element;
        host.append(copy);el.replaceWith(host);visiting.add(href);
        let edited:boolean;
        try{edited=visit(copy);}finally{host.replaceWith(el);visiting.delete(href);}
        if(edited){
          if(privateDefinition(root,target,el))target.replaceWith(copy);
          else{
            uniqueSvgIds(copy);
            const defs=document.createElementNS(root.namespaceURI,'defs');
            defs.append(copy);root.prepend(defs);el.href.baseVal='#'+copy.id;
          }
          changed=true;
        }
      }else{
        for(const channel of ['fill','stroke'] as const){
          const value=style[channel];
          if(!CSS.supports('color',value)||paintAlpha(normalized(value))===0)continue;
          result.first??=normalized(value);
          if(!color)return false;
          const paint=recoloredPaint(value,color);
          if(paint!==value){el.style.setProperty(channel,paint,'important');changed=true;}
        }
      }
      if(!color&&result.first)return false;
    }
    return changed;
  };
  result.changed=visit(root);
  return result;
}

const colors=new WeakMap<SvgObj,string|null>();
export function svgColor(object:SvgObj):string|null {
  if(object.pdfPage)return null;
  if(colors.has(object))return colors.get(object)!;
  const color=withSvgLayout(object,root=>svgPaints(root).first);
  colors.set(object,color);
  return color;
}

export function recolorSvg(object:SvgObj,color:string):SvgObj {
  if(object.pdfPage)return object;
  return withSvgLayout(object,root=>{
    if(!svgPaints(root,color).changed)return object;
    const next={...object,source:new XMLSerializer().serializeToString(root)};
    colors.set(next,normalized(color));
    return next;
  });
}
