// Браузер раскладывает всё слово до разбиения: кернинг, привязка text-anchor и координаты tspan уже учтены.
import { erasureMask, flatErasures } from '../core/erasures.ts';
import { withClipBounds } from '../core/clip.ts';
import { objectMatrix, transformObject } from '../core/transform.ts';
import type { SvgObj } from '../core/types.ts';
import { withSvgLayout } from './svg-edit.ts';
import { svgFragment } from './svg-fragment.ts';

const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});

/** У надписи со встроенным CSS закрепляем оформление до изъятия букв из дерева селекторов. */
function inlineSheetStyles(root:SVGSVGElement):void {
  const sheets=[...root.querySelectorAll('style')];
  if(!sheets.length)return;
  const elements=[root,...root.querySelectorAll<SVGElement>('*')].filter(el=>el instanceof SVGElement&&!el.matches('style'));
  const styles=elements.map(el=>{
    const style=getComputedStyle(el);
    return [...style].map(name=>[name,style.getPropertyValue(name)] as const);
  });
  sheets.forEach(el=>el.remove());
  elements.forEach((el,i)=>{
    const style=getComputedStyle(el);
    for(const [name,value] of styles[i])if(style.getPropertyValue(name)!==value)el.style.setProperty(name,value);
  });
}

function textLetters(text:SVGTextElement) {
  const walker=document.createTreeWalker(text,NodeFilter.SHOW_TEXT);
  const runs:{parent:Element;value:string}[]=[];
  while(walker.nextNode()){
    const node=walker.currentNode;
    if(!node.parentElement?.closest('title,desc'))runs.push({parent:node.parentElement!,value:node.nodeValue??''});
  }
  const length=text.getNumberOfChars();
  if(runs.reduce((sum,r)=>sum+r.value.length,0)!==length){
    // XML с отступами и переносами. По умолчанию SVG сворачивает их в один пробел.
    let space=true;
    for(const run of runs){
      run.value=run.value.replace(/[\t\r\n ]+/g,' ');
      if(space)run.value=run.value.replace(/^ /,'');
      if(run.value)space=run.value.endsWith(' ');
    }
    const last=runs.findLast(r=>r.value.length);
    if(last)last.value=last.value.trimEnd();
  }
  const value=runs.map(r=>r.value).join('');
  if(value.length!==length||!value)return [];
  let run=0,start=0;
  const letters=[];
  for(const {segment,index} of graphemes.segment(value)){
    if(!segment.trim())continue;
    while(index>=start+runs[run].value.length)start+=runs[run++].value.length;
    const point=text.getStartPositionOfChar(index);
    const parent=runs[run].parent;
    const stretched=parent.closest('[lengthAdjust="spacingAndGlyphs"][textLength]');
    const width=stretched?text.getSubStringLength(index,segment.length):undefined;
    letters.push({value:segment,parent,x:point.x,y:point.y,angle:text.getRotationOfChar(index),width});
  }
  return letters;
}

function placeLetter(o:SvgObj,part:SvgObj):SvgObj {
  const dx=part.ox,dy=part.oy;
  const clip=o.clip?.map(p=>({x:p.x-dx,y:p.y-dy}));
  const erasures=flatErasures(o.erasures)?.map(([x,y,u,v,r,...m])=>{
    if(!m.length)return [x-dx,y-dy,u-dx,v-dy,r];
    return [x,y,u,v,r,...m.slice(0,4),m[4]-dx,m[5]-dy];
  });
  const local={...part,z:o.z,...(clip?{clip}:{}),...(erasures?{erasures:erasureMask(erasures)}:{}),...(o.multiply?{multiply:true}:{})};
  return withClipBounds(transformObject(local,objectMatrix(o),false) as SvgObj);
}

export function splitSvgText(object:SvgObj,nextId:()=>number):SvgObj[]|null {
  if(object.pdfPage)return null;
  return withSvgLayout(object,root=>{
    const leaves=[...root.querySelectorAll('text,path,rect,ellipse,circle,line,polyline,polygon,image,use')]
      .filter(el=>!el.closest('defs,clipPath,mask,pattern,marker,symbol'));
    const text=leaves[0];
    if(leaves.length!==1||!(text instanceof SVGTextElement))return null;
    for(let el:Element|null=text;el;el=el.parentElement){
      const style=getComputedStyle(el);
      if(style.filter!=='none'||style.maskImage!=='none'||style.clipPath!=='none')return null;
    }
    inlineSheetStyles(root);
    const letters=textLetters(text);
    if(letters.length<2)return null;
    const result:SvgObj[]=[];
    for(const letter of letters){
      const copy=text.cloneNode(false) as SVGTextElement;
      const ancestors:Element[]=[];
      for(let el:Element|null=letter.parent;el&&el!==text;el=el.parentElement)ancestors.push(el);
      let leaf:SVGElement=copy;
      for(const ancestor of ancestors.reverse()){
        // На кривой начало и угол уже измерены у каждого знака. После разбиения
        // буква получает эту позу и собственный tspan с тем же оформлением.
        let child:SVGElement;
        if(ancestor.localName==='textPath'){
          child=document.createElementNS(text.namespaceURI,'tspan') as SVGTSpanElement;
          for(const attr of ancestor.attributes){
            if(!['href','path','startOffset','method','spacing','side'].includes(attr.localName))
              child.setAttributeNS(attr.namespaceURI,attr.name,attr.value);
          }
        }else child=ancestor.cloneNode(false) as SVGElement;
        leaf.append(child);leaf=child;
      }
      for(const el of [copy,...copy.querySelectorAll<SVGElement>('*')]){
        for(const name of ['x','y','dx','dy','rotate','textLength','lengthAdjust']){
          el.removeAttribute(name);
          if(name!=='rotate')el.style.removeProperty(name);
        }
        el.style.setProperty('text-anchor','start','important');
      }
      copy.setAttribute('x',String(letter.x));copy.setAttribute('y',String(letter.y));
      if(letter.angle)copy.setAttribute('rotate',String(letter.angle));
      if(letter.width!==undefined){copy.setAttribute('textLength',String(letter.width));copy.setAttribute('lengthAdjust','spacingAndGlyphs');}
      leaf.textContent=letter.value;
      text.replaceWith(copy);
      const part=svgFragment(root,copy,result.length?nextId():object.id,0,0);
      copy.replaceWith(text);
      if(!part)return null;
      result.push(placeLetter(object,part));
    }
    return result;
  });
}
