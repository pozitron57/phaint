// Показываем одну из экспортируемых картинок с её настоящими пикселями.
// Сжимаем весь исходник в Worker. Масштаб и обрезка образцов влияют только на показ.
import { t } from '../core/language.ts';
import { compactBytes } from './file-stats.ts';
import type { ImageObj, SvgObj } from '../core/types.ts';
import { h } from '../ui/dom.ts';
import { drawObj, imagePixelSize, prepareObjects } from '../view/draw.ts';
import type { DocumentData } from './codec.ts';
import type { VectorOptions } from './export-options.ts';
import { imageMarkup, type ImageLayers } from './image-layers.ts';
import { DocumentWorker } from './worker-client.ts';

type Size={width:number;height:number};
type Picture=ImageObj|SvgObj;
const W=396,H=216;

function bytes(url:string):number {
  const length=url.length-url.indexOf(',')-1;
  return Math.floor(length*3/4)-(url.endsWith('==')?2:url.endsWith('=')?1:0);
}

function caption(canvas:HTMLCanvasElement,label:string,size:Size,length:number) {
  const el=canvas.parentElement!.querySelector('figcaption')!;
  const volume=compactBytes(length);
  const title=t('export.imageBytesHint');
  el.replaceChildren(label,h('span',{title},size.width+' × '+size.height+' px · '+volume));
}

// Ищем участок с большим количеством границ на миниатюре. У скриншотов
// с широкими белыми полями это обычно мелкий текст, индексы или рисунок.
function detail(ctx:CanvasRenderingContext2D,zoom:number) {
  const pixels=ctx.getImageData(0,0,W,H).data;
  const tone=new Uint8Array(W*H);
  for(let i=0;i<tone.length;i++){
    const p=i*4;
    tone[i]=(255-(pixels[p]+2*pixels[p+1]+pixels[p+2])/4)*pixels[p+3]/255;
  }
  const w=Math.min(W,Math.max(8,Math.round(W/zoom))),h=Math.min(H,Math.max(4,Math.round(H/zoom)));
  const sums=new Uint32Array((W+1)*(H+1));
  let best=0,cx=W/2,cy=H/2;
  for(let y=1;y<=H;y++){
    let row=0;
    for(let x=1;x<=W;x++){
      const i=(y-1)*W+x-1,j=y*(W+1)+x;
      if(x>1&&y>1)row+=Math.abs(tone[i]-tone[i-1])+Math.abs(tone[i]-tone[i-W]);
      sums[j]=sums[j-W-1]+row;
      if(x<w||y<h)continue;
      const top=j-h*(W+1);
      const score=sums[j]-sums[j-w]-sums[top]+sums[top-w];
      if(score>best){best=score;cx=x-w/2;cy=y-h/2;}
    }
  }
  return {x:cx,y:cy};
}

function comparisonView(before:HTMLCanvasElement,after:HTMLCanvasElement,signal:AbortSignal) {
  const canvases=[before,after];
  for(const canvas of canvases){canvas.width=W;canvas.height=H;}
  const left=before.getContext('2d',{willReadFrequently:true})!;
  const right=after.getContext('2d',{willReadFrequently:true})!;
  let original:ImageObj,processed:Picture|undefined;
  let fit=1,zoom=1,x=0,y=0,focus={x:W/2,y:H/2},closeUp=false;
  // Общий центр в координатах миниатюры, независимо от разрешения после экспорта.
  function center(cx:number,cy:number){
    const b=original.bbox;
    const bound=(value:number,extent:number,viewport:number)=>{
      const limit=Math.max(0,(extent*fit-viewport/zoom)/2);
      return Math.max(viewport/2-limit,Math.min(viewport/2+limit,value));
    };
    focus={x:bound(cx,b.maxX-b.minX,W),y:bound(cy,b.maxY-b.minY,H)};
  }
  function paint(ctx:CanvasRenderingContext2D,picture?:Picture) {
    ctx.resetTransform();ctx.clearRect(0,0,W,H);
    if(!picture)return;
    const s=fit*(closeUp?zoom:1);
    const dx=closeUp?(W/2-focus.x)*zoom:0,dy=closeUp?(H/2-focus.y)*zoom:0;
    drawObj(ctx,picture,{a:s,b:0,c:0,d:s,e:0,f:0},W/2-x*s+dx,H/2-y*s+dy);
  }
  function repaint(){
    paint(left,original);paint(right,processed);
  }
  function show(){
    repaint();
    for(const canvas of canvases){
      const label=closeUp?t('export.imageZoomOut'):t('export.imageZoomIn');
      canvas.title=label;canvas.setAttribute('aria-label',label);
      canvas.style.cursor=closeUp?'grab':'zoom-in';
    }
  }
  const scale=(canvas:HTMLCanvasElement)=>Math.min(canvas.clientWidth/W,canvas.clientHeight/H);
  let drag:{canvas:HTMLCanvasElement;id:number;x:number;y:number;scale:number;start:typeof focus}|undefined;
  let dragged=false;
  function pan(e:PointerEvent){
    if(!drag||drag.id!==e.pointerId)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(!dragged&&Math.hypot(dx,dy)<3)return;
    dragged=true;
    center(drag.start.x-dx/drag.scale,drag.start.y-dy/drag.scale);
    repaint();
  }
  function stop(){
    if(!drag)return;
    drag.canvas.style.cursor='grab';
    drag=undefined;
  }
  const end=(e:PointerEvent)=>{if(drag?.id===e.pointerId)stop();};
  window.addEventListener('pointermove',pan,{signal});
  window.addEventListener('pointerup',end,{signal});
  window.addEventListener('pointercancel',end,{signal});
  window.addEventListener('blur',stop,{signal});
  for(const canvas of canvases){
    canvas.tabIndex=0;
    canvas.setAttribute('role','button');
    canvas.onpointerdown=e=>{
      if(drag||e.button!==0)return;
      dragged=false;
      if(!closeUp)return;
      drag={canvas,id:e.pointerId,x:e.clientX,y:e.clientY,scale:scale(canvas)*zoom,start:focus};
      canvas.style.cursor='grabbing';
      try{canvas.setPointerCapture(e.pointerId);}catch{}
    };
    canvas.onlostpointercapture=end;
    canvas.onclick=e=>{
      // Chromium отправляет click и после перетаскивания с захватом указателя.
      if(!original||drag)return;
      if(dragged){dragged=false;return;}
      if(!closeUp&&(e.clientX||e.clientY)){
        const rect=canvas.getBoundingClientRect(),s=scale(canvas);
        center(W/2+(e.clientX-rect.left-rect.width/2)/s,H/2+(e.clientY-rect.top-rect.height/2)/s);
      }
      closeUp=!closeUp;
      show();
    };
    canvas.onkeydown=e=>{
      if(e.key==='Enter'||e.key===' '){
        e.preventDefault();e.stopPropagation();
        if(!drag){dragged=false;canvas.click();}
      }
    };
  }
  return {
    original(image:ImageObj,size:Size){
      stop();
      original=image;processed=undefined;
      const b=image.bbox,m=image.matrix;
      x=(b.minX+b.maxX)/2;y=(b.minY+b.maxY)/2;
      fit=Math.min(W/Math.max(.001,b.maxX-b.minX),H/Math.max(.001,b.maxY-b.minY));
      // Два пикселя образца на исходный пиксель. Учитываем масштаб
      // объекта на холсте, включая импорт с другим физическим размером.
      const area=image.width*image.height*(m?Math.abs(m.a*m.d-m.b*m.c):1);
      zoom=Math.max(2,2*Math.sqrt(size.width*size.height/Math.max(.001,area))/fit);
      closeUp=false;
      paint(left,image);
      const target=detail(left,zoom);
      center(target.x,target.y);
      closeUp=true;
      show();
      caption(before,t('export.before'),size,bytes(image.source));
    },
    processed(image:Picture,size:Size,length:number){
      processed=image;
      paint(right,image);
      caption(after,t('export.after'),size,length);
    },
  };
}

export function imagePreview(images:ImageObj[],before:HTMLCanvasElement,after:HTMLCanvasElement,hint:HTMLElement,signal:AbortSignal) {
  const pixels=(o:ImageObj)=>{const s=imagePixelSize(o);return s?s.width*s.height:0;};
  const items=images.toSorted((a,b)=>pixels(b)-pixels(a));
  const view=comparisonView(before,after,signal);
  const worker=new DocumentWorker();
  signal.addEventListener('abort',()=>worker.dispose(),{once:true});
  const counter=h('span',{'aria-live':'polite'});
  const prev=h('button',{type:'button',class:'export-image-prev','aria-label':t('export.imagePrev')},'‹');
  const next=h('button',{type:'button',class:'export-image-next','aria-label':t('export.imageNext')},'›');
  const navigation=h('span',{class:'export-image-nav',hidden:items.length<2},prev,counter,next);
  const status=after.parentElement!.querySelector('figcaption')!;
  let index=0,shown:ImageObj|undefined,latest:VectorOptions|undefined,busy=false;
  async function render(image:ImageObj,options:VectorOptions) {
    busy=true;
    after.setAttribute('aria-busy','true');
    const current=()=>!signal.aborted&&options===latest&&items[index]===image;
    try{
      if(shown!==image){
        if(!imagePixelSize(image))await prepareObjects([image],signal);
        if(!current())return;
        view.original(image,imagePixelSize(image)!);
        shown=image;
      }
      const data:DocumentData={
        objects:[image],grid:{enabled:false,step:30,save:false},view:{x:0,y:0,scale:1,rotSteps:0},
        exportOptions:{...options,editable:false},
      };
      const result=await worker.run<string|ImageLayers>('image-preview',data,signal);
      if(!current())return;
      let output:Picture,length:number,size:Size;
      if(typeof result==='string'){
        output=result===image.source?image:{...image,source:result};
        if(output!==image)await prepareObjects([output],signal);
        size=imagePixelSize(output)!;
        length=bytes(result);
      }else{
        const {width,height,photos,background}=result;
        const source='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'">'+
          imageMarkup(width,height,'href',background,result)+'</svg>';
        output={...image,kind:'svg',source};
        await prepareObjects([output],signal);
        size=result;
        length=photos.reduce((sum,p)=>sum+bytes(p.source),bytes(background));
      }
      if(current()){
        view.processed(output,size,length);
        after.style.visibility='';
        if(output===image&&options.imageMode==='hybrid'&&options.imageQuality!==100)
          hint.textContent=t('export.imageUnchanged');
      }
    }catch{
      if(current()){
        after.style.visibility='hidden';
        status.textContent=t('export.previewUnavailable');
      }
    }finally{
      busy=false;
      if(!signal.aborted&&!current()&&latest)void render(items[index],latest);
      else after.removeAttribute('aria-busy');
    }
  }
  // Во время перетаскивания один запрос в работе, на очереди только последний.
  function request(){
    if(!latest)return;
    hint.textContent=latest.imageMode==='original'?t('export.imageOriginalHint'):latest.imageMode==='mono'?t('export.imageMonoHint'):
      latest.imageQuality===100?t('export.imageLosslessHint'):t('export.imageHybridHint');
    counter.textContent=(index+1)+' / '+items.length;
    if(items[index]!==shown){
      after.style.visibility='hidden';
      status.textContent=t('export.after');
    }
    if(!busy)void render(items[index],latest);
  }
  prev.onclick=()=>{index=(index+items.length-1)%items.length;request();};
  next.onclick=()=>{index=(index+1)%items.length;request();};
  return {navigation,update({imageMode,imageMaxSide,imageQuality}:VectorOptions){
    if(latest&&latest.imageMode===imageMode&&latest.imageMaxSide===imageMaxSide&&latest.imageQuality===imageQuality)return;
    latest={quality:'maximum',imageMode,imageMaxSide,imageQuality};
    request();
  }};
}
