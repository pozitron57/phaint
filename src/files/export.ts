// Выбор формата и растровый экспорт. PDF печатается векторным в системном мосте;
// браузер использует свою печать. Размер растра ограничен, чтобы не перегружать память.
import { currentLanguage, t } from '../core/language.ts';
import { abortable, cancellationPoint, checkCancelled } from '../core/cancel.ts';
import { h } from '../ui/dom.ts';
import type { ImageObj } from '../core/types.ts';
import { imagePixelSize } from '../view/draw.ts';
import { exportDraft, rasterSize, rasterWidthLimit, exportHasGrid, MAX_IMAGE_SIDE, type ExportSettings,
  inkOptions, MAX_INK_TOLERANCE, MIN_INK_WIDTH, MAX_INK_WIDTH, type InkMode, imageMode, type VectorOptions } from './export-options.ts';
import { inkPreview } from './ink-preview.ts';
import { imagePreview } from './image-preview.ts';
import { exportEstimate, type OriginalSize } from './export-estimate.ts';
import { exportSize, type DocumentData } from './codec.ts';
import { SVG_VERSIONS, type SvgVersion } from './svg-version.ts';
export {rasterSize} from './export-options.ts';

/** Курсор может уйти выше/ниже полосы: значение следует только горизонтальному движению. */
function captureSlider(input:HTMLInputElement,signal:AbortSignal):void {
  let pointer=-1;
  const apply=(e:PointerEvent)=>{
    const r=input.getBoundingClientRect(),t=Math.max(0,Math.min(1,(e.clientX-r.left-8)/Math.max(1,r.width-16))),min=Number(input.min),max=Number(input.max),step=Number(input.step)||1;
    input.value=String(Math.min(max,min+Math.round(t*(max-min)/step)*step));input.dispatchEvent(new Event('input',{bubbles:true}));
  };
  const stop=()=>{if(pointer<0)return;const id=pointer;pointer=-1;try{input.releasePointerCapture(id);}catch{}input.dispatchEvent(new Event('change',{bubbles:true}));};
  input.addEventListener('pointerdown',e=>{if(e.button!==0||input.disabled)return;e.preventDefault();input.focus();pointer=e.pointerId;try{input.setPointerCapture(pointer);}catch{}apply(e);},{signal});
  window.addEventListener('pointermove',e=>{if(e.pointerId===pointer){e.preventDefault();apply(e);}},{signal});
  for(const type of ['pointerup','pointercancel'])window.addEventListener(type,e=>{if((e as PointerEvent).pointerId===pointer)stop();},{signal});
  window.addEventListener('blur',stop,{signal});signal.addEventListener('abort',stop,{once:true});
}

/** У каждой группы одна остановка Tab. Стрелки перебирают доступные варианты. */
function optionButtons<T extends string>(label:string,values:readonly T[],title:(value:T)=>string,choose:(value:T)=>void) {
  const group=document.createElement('div');
  group.className='export-option-buttons';
  group.setAttribute('role','radiogroup');
  group.setAttribute('aria-label',label);
  const buttons=values.map(value=>{
    const button=document.createElement('button');
    button.type='button';
    button.value=value;
    button.textContent=title(value);
    button.setAttribute('role','radio');
    button.onclick=()=>choose(value);
    group.append(button);
    return button;
  });
  group.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    e.preventDefault();e.stopPropagation();
    const available=buttons.filter(button=>!button.disabled);
    const index=available.indexOf(document.activeElement as HTMLButtonElement);
    const next=e.key==='Home'?0:e.key==='End'?available.length-1:(index+(e.key==='ArrowRight'?1:-1)+available.length)%available.length;
    available[next].click();available[next].focus();
  };
  const select=(value:T)=>{
    for(const button of buttons){
      const active=button.value===value;
      button.setAttribute('aria-checked',String(active));
      button.tabIndex=active?0:-1;
    }
  };
  return {group,buttons,select};
}

export type ExportChoice = ExportSettings & {svgVersion:SvgVersion};

function comparison(){
  const before=h('canvas'),after=h('canvas');
  const box=h('div',{class:'export-comparison'},
    h('figure',{},before,h('figcaption',{},t('export.before'))),
    h('figure',{},after,h('figcaption',{},t('export.after'))));
  return {before,after,box};
}

function slider(group:HTMLFieldSetElement,signal:AbortSignal,id:string,label:string,min:number,max:number,step:number,change:(n:number)=>void,title?:string){
  const input=h('input',{id,type:'range',min,max,step,'aria-label':label});
  const value=h('output',{'aria-live':'polite'});
  const row=h('label',{class:'export-slider',htmlFor:id,title},label,input,value);
  group.append(row);
  captureSlider(input,signal);
  input.oninput=()=>change(input.valueAsNumber);
  return (position:number,text:string,visible=true)=>{
    row.hidden=!visible;
    input.valueAsNumber=position;
    value.textContent=text;
    input.setAttribute('aria-valuetext',text);
  };
}

function inkControls(draft:ExportChoice,signal:AbortSignal,estimate:()=>void){
  const sample=comparison(),preview=inkPreview(sample.before,sample.after,signal);
  const mode=h('select',{id:'inkMode','aria-label':t('export.inkMode')},
    h('option',{value:'pressure'},t('export.inkPressure')),
    h('option',{value:'per-stroke'},t('export.inkPerStroke')),
    h('option',{value:'uniform'},t('export.inkUniform')));
  const group=h('fieldset',{class:'export-ink'},h('legend',{},t('export.ink')),sample.box,
    h('label',{htmlFor:mode.id},t('export.inkMode'),mode));
  function change(values:Partial<VectorOptions>){
    if(draft.format==='svg'||draft.format==='pdf')Object.assign(draft[draft.format],values);
    sync();estimate();
  }
  mode.onchange=()=>change({inkMode:mode.value as InkMode});
  const tolerance=slider(group,signal,'inkTolerance',t('export.inkTolerance'),0,MAX_INK_TOLERANCE,.01,inkTolerance=>change({inkTolerance}));
  const width=slider(group,signal,'inkWidth',t('export.inkWidth'),MIN_INK_WIDTH,MAX_INK_WIDTH,.1,inkWidth=>change({inkWidth}));
  group.append(h('p',{},t('export.inkToleranceHint')));
  const number=new Intl.NumberFormat(currentLanguage(),{maximumFractionDigits:2});
  function sync(){
    const f=draft.format;
    if(f!=='svg'&&f!=='pdf'){group.hidden=true;return;}
    group.hidden=false;
    const {inkMode,inkWidth,inkTolerance}=inkOptions(draft[f]);
    mode.value=inkMode;
    tolerance(inkTolerance,number.format(inkTolerance)+' px');
    width(inkWidth,number.format(inkWidth)+' px',inkMode==='uniform');
    preview(draft[f]);
  }
  return {group,sync};
}

/** Предлагать только пределы, способные уменьшить хотя бы одну картинку.
 * Помним и явный выбор из предыдущего документа, даже если его размеры были больше. */
function sideLimits(images:ImageObj[],draft:ExportChoice){
  const steps=[128,256,320,480,600,640,720,800,900,960,1024,1100,1200,1280,1400,1440,1500,1600,
    1800,1920,2000,2048,2200,2400,2560,2800,3000,3200,3840,4096,5000,6000,8000,10000,MAX_IMAGE_SIDE];
  let longest=0;
  for(const image of images){
    const size=imagePixelSize(image);
    if(!size){longest=Infinity;break;}
    longest=Math.max(longest,size.width,size.height);
  }
  const limits=new Set(steps.filter(n=>n<longest));
  for(const {imageMaxSide} of [draft.svg,draft.pdf])if(imageMaxSide)limits.add(imageMaxSide);
  return [...Array.from(limits).sort((a,b)=>a-b),0,undefined];
}

function imageControls(draft:ExportChoice,images:ImageObj[],signal:AbortSignal,estimate:()=>void){
  const sample=comparison(),hint=h('p',{id:'imageModeHint'});
  const preview=imagePreview(images,sample.before,sample.after,hint,signal);
  const mode=h('select',{id:'imageMode','aria-label':t('export.imageMode'),'aria-describedby':'imageModeHint'},
    h('option',{value:'original'},t('export.imageOriginal')),
    h('option',{value:'hybrid'},t('export.imageHybrid')),
    h('option',{value:'mono'},t('export.imageMono')));
  const group=h('fieldset',{class:'export-images'},h('legend',{},t('export.embeddedImages'),preview.navigation),sample.box,
    h('label',{htmlFor:mode.id},t('export.imageMode'),mode));
  mode.onchange=()=>{
    if(draft.format==='svg'||draft.format==='pdf')draft[draft.format].imageMode=imageMode(mode.value);
    sync();estimate();
  };
  const imageSides=sideLimits(images,draft);
  const side=slider(group,signal,'imageMaxSide',t('export.imageMaxSide'),0,imageSides.length-1,1,index=>{
    if(draft.format!=='svg'&&draft.format!=='pdf')return;
    const options=draft[draft.format];
    if(imageSides[index]===undefined)delete options.imageMaxSide;
    else options.imageMaxSide=imageSides[index];
    sync();estimate();
  },t('export.imageSizeHint'));
  const quality=slider(group,signal,'imageQuality',t('export.imageQuality'),10,100,1,q=>{
    if(draft.format==='svg'||draft.format==='pdf')draft[draft.format].imageQuality=q;
    sync();estimate();
  });
  group.append(hint);
  function sync(){
    const f=draft.format;
    if(f!=='svg'&&f!=='pdf'){group.hidden=true;return;}
    group.hidden=false;
    const options=draft[f],selected=imageMode(options.imageMode);
    mode.value=selected;
    const limit=options.imageMaxSide,q=options.imageQuality!;
    const size=limit===undefined?t('export.imageAuto'):limit?t('export.imageLimit',{limit}):t('export.originalImageSize');
    side(imageSides.indexOf(limit),size,selected!=='original');
    quality(q,q+' %',selected==='hybrid');
    preview.update(options);
  }
  return {group,sync};
}

export function chooseExport(data:DocumentData,selected:number,settings:ExportChoice,svgOnly:boolean,pdfPages:number,original?:OriginalSize):Promise<ExportChoice|null> {
  return new Promise(resolve=>{
    const pictures=data.objects.filter((o):o is ImageObj=>o.kind==='image'&&!o.pdfPage);
    const hasInk=data.objects.some(o=>o.kind==='stroke'&&!o.shape&&!o.marker);
    const withoutGrid=exportSize({...data,grid:{...data.grid,save:false}});
    const withGrid=exportSize({...data,grid:{...data.grid,save:true}});
    let {width,height}=withoutGrid;
    const draft:ExportChoice={...exportDraft(settings),svgVersion:settings.svgVersion};
    if(svgOnly)draft.format='svg';
    const events=new AbortController();
    const {summary,estimate}=exportEstimate(data,draft,pdfPages,original,events.signal);
    const dialog=document.createElement('dialog');dialog.className='file-dialog export-dialog';
    dialog.setAttribute('aria-label',t('file.exportDrawing'));
    const content=document.createElement('div');content.className='export-content';
    dialog.append(h('header',{},
      h('h3',{},svgOnly?t('export.saveSelectionAsSvg'):t('export.export')),
      selected>0&&h('span',{},t('export.selected',{count:selected}))));
    const select=(name:string,options:Array<[string,string]>)=>{
      const label=document.createElement('label');label.textContent=name;
      const input=document.createElement('select');input.setAttribute('aria-label',name);
      for(const [value,text] of options){const option=document.createElement('option');option.value=value;option.textContent=text;input.append(option);}
      label.append(input);dialog.append(label);return {label,input};
    };
    const formats=optionButtons(t('export.format'),['svg','pdf','png','jpg'] as const,f=>f.toUpperCase(),f=>{draft.format=f;sync();});
    formats.group.classList.add('export-formats');
    for(const button of formats.buttons){button.dataset.format=button.value;button.disabled=svgOnly&&button.value!=='svg';}
    formats.group.hidden=svgOnly;
    dialog.append(formats.group);
    const versionRow=document.createElement('div');versionRow.className='export-version';
    const versionLabel=document.createElement('span');versionLabel.textContent=t('file.svgVersion');
    const versions=optionButtons(versionLabel.textContent,SVG_VERSIONS,v=>'SVG '+v,v=>{draft.svgVersion=v;sync();});
    versionRow.append(versionLabel,versions.group);
    const gzip=h('input',{id:'gzip',type:'checkbox',checked:draft.svg.gzip,'aria-label':t('export.gzip')});
    gzip.onchange=()=>{draft.svg.gzip=gzip.checked;estimate();};
    const gzipLabel=h('label',{class:'export-check',title:t('export.gzipHint')},gzip,svgOnly?t('export.gzip'):'SVGZ');
    const svgo=h('input',{type:'checkbox',checked:draft.svg.svgo,'aria-label':t('export.additionalSvgCompression')});
    svgo.onchange=()=>{draft.svg.svgo=svgo.checked;estimate();};
    const svgoLabel=h('label',{class:'export-check',title:t('export.optimizedSvgHint')},svgo,t('export.optimizeSvgWithSvgo'));
    const svgRow=h('div',{class:'export-svg'},versionRow,gzipLabel,svgoLabel);dialog.append(svgRow);
    const pdfLayout=select(t('export.pdfPages'),[['pages',t('export.originalPages', {count:pdfPages})],['sheet',t('export.oneLongPage')]]);
    pdfLayout.input.value=draft.pdf.layout;pdfLayout.input.addEventListener('change',()=>{draft.pdf.layout=pdfLayout.input.value as 'pages'|'sheet';sync();});
    const gridLabel=document.createElement('label');gridLabel.className='export-check';
    const includeGrid=document.createElement('input');includeGrid.type='checkbox';includeGrid.setAttribute('aria-label',t('export.includeGrid'));gridLabel.append(includeGrid,t('export.includeGrid'));
    const backgroundLabel=document.createElement('label');backgroundLabel.className='export-check';
    const background=document.createElement('input');background.type='checkbox';background.checked=draft.svgWhiteBackground;
    background.setAttribute('aria-label',t('file.saveWhiteBackground'));
    background.onchange=()=>{draft.svgWhiteBackground=background.checked;estimate();};
    backgroundLabel.append(background,t('file.saveWhiteBackground'));
    const pageOptions=document.createElement('div');pageOptions.className='export-page-options';pageOptions.append(gridLabel,backgroundLabel);dialog.append(pageOptions);
    const ink=hasInk?inkControls(draft,events.signal,estimate):null;
    const images=pictures.length?imageControls(draft,pictures,events.signal,estimate):null;
    if(ink)dialog.classList.add('with-ink');
    if(images)dialog.classList.add('with-images');
    const sections=h('div',{class:'export-sections'},ink?.group,images?.group);
    dialog.append(sections);
    const widthLabel=document.createElement('label');widthLabel.textContent=t('export.widthPx');
    const widthSlider=document.createElement('input');widthSlider.type='range';widthSlider.min='1';widthSlider.max=String(rasterWidthLimit(width,height));widthSlider.step='1';widthSlider.setAttribute('aria-label',t('export.imageWidth'));
    const widthNumber=document.createElement('input');widthNumber.type='number';widthNumber.min='1';widthNumber.max=widthSlider.max;widthNumber.step='1';widthNumber.setAttribute('aria-label',t('export.widthInPixels'));
    const widthControls=document.createElement('span');widthControls.className='export-width';widthControls.append(widthSlider,widthNumber);widthLabel.append(widthControls);dialog.append(widthLabel);
    const jpegLabel=document.createElement('label');jpegLabel.textContent=t('export.jpgQuality');
    const jpeg=document.createElement('input');jpeg.type='range';jpeg.min='10';jpeg.max='100';jpeg.step='1';jpeg.setAttribute('aria-label',t('export.jpgQuality'));
    const value=document.createElement('output');value.setAttribute('aria-live','polite');
    const controls=document.createElement('span');controls.className='export-jpeg';controls.append(jpeg,value);jpegLabel.append(controls);dialog.append(jpegLabel);
    const pngLabel=document.createElement('label');pngLabel.textContent=t('export.pngCompression');
    const png=document.createElement('input');png.type='range';png.min='0';png.max='9';png.step='1';png.setAttribute('aria-label',t('export.pngCompression'));
    const pngValue=document.createElement('output');pngValue.setAttribute('aria-live','polite');const pngControls=document.createElement('span');pngControls.className='export-jpeg';pngControls.append(png,pngValue);pngLabel.append(pngControls);dialog.append(pngLabel);
    const description=document.createElement('p');description.className='export-description';dialog.append(description);
    // Меняется только содержимое: рамка диалога и нижние кнопки остаются на месте.
    content.append(...dialog.childNodes);dialog.append(content);
    const sync=()=>{
      const f=draft.format,vector=f==='svg'||f==='pdf';
      formats.select(f);versions.select(draft.svgVersion);images?.sync();ink?.sync();
      const originalPages=f==='pdf'&&pdfPages>0&&draft.pdf.layout==='pages',gridIncluded=exportHasGrid(draft,data.grid.enabled,pdfPages);
      ({width,height}=gridIncluded?withGrid:withoutGrid);
      includeGrid.disabled=!data.grid.enabled||originalPages;includeGrid.checked=gridIncluded;gridLabel.style.opacity=includeGrid.disabled?'.5':'';
      includeGrid.title=originalPages?t('export.gridUnavailableForPages'):!data.grid.enabled?t('export.theGridIsHiddenPressGOnThe'):'';
      widthSlider.max=widthNumber.max=String(rasterWidthLimit(width,height));
      svgRow.hidden=f!=='svg';versionRow.hidden=svgOnly||f!=='svg';pdfLayout.label.hidden=f!=='pdf'||!pdfPages;
      backgroundLabel.hidden=f!=='svg';
      sections.hidden=!vector||(!ink&&!images);
      widthLabel.hidden=vector;jpegLabel.hidden=f!=='jpg';pngLabel.hidden=f!=='png';
      if(vector){
        description.textContent=originalPages?t('export.originalPagesHint'):'';
        if(f==='pdf'&&data.pdf&&pdfPages)description.textContent+=t('export.originalPageQuality');
      }else{
        const options=draft[f];options.width=rasterSize(width,height,options.width||width*(options.scale??2)).width;delete options.scale;
        widthSlider.value=widthNumber.value=String(draft[f].width);const size=rasterSize(width,height,draft[f].width);
        description.textContent=t('export.dimensions', {width:size.width, height:size.height})+(f==='png'?t('export.pngCompressionHint'):t('export.jpegQualityHint'));
      }
      description.hidden=!description.textContent;
      jpeg.value=String(draft.jpg.quality);value.textContent=`${draft.jpg.quality} %`;
      png.value=String(draft.png.compression);pngValue.textContent=`${draft.png.compression} / 9`;
      estimate();
    };
    includeGrid.onchange=()=>{draft.includeGrid=includeGrid.checked;sync();};
    const setWidth=(n:number)=>{if(draft.format==='png'||draft.format==='jpg')draft[draft.format].width=rasterSize(width,height,n).width;sync();};
    widthSlider.oninput=()=>setWidth(Number(widthSlider.value));
    widthNumber.onchange=()=>setWidth(Number(widthNumber.value)||1);
    jpeg.oninput=()=>{draft.jpg.quality=Number(jpeg.value);sync();};
    png.oninput=()=>{draft.png.compression=Number(png.value);sync();};
    for(const input of [widthSlider,jpeg,png])captureSlider(input,events.signal);
    sync();
    const finish=(value:ExportChoice|null)=>{events.abort();dialog.close();dialog.remove();resolve(value);};
    const cancel=document.createElement('button');cancel.className='btn export-cancel';cancel.textContent=t('settings.cancel');cancel.onclick=()=>finish(null);
    const save=document.createElement('button');save.className='btn';save.textContent=svgOnly?t('settings.save'):t('file.export');save.onclick=()=>finish(draft);
    const actions=document.createElement('div');actions.className='export-actions';actions.append(summary,cancel,save);dialog.append(actions);
    dialog.oncancel=e=>{e.preventDefault();finish(null);};
    dialog.onkeydown=e=>{if(e.code==='Enter'&&!(e.target instanceof HTMLSelectElement)&&!(e.target instanceof HTMLButtonElement)){
      e.preventDefault();
      // Enter не снимает фокус: фиксируем набранное число до сохранения черновика.
      if(e.target instanceof HTMLInputElement&&e.target.type==='number')e.target.dispatchEvent(new Event('change',{bubbles:true}));
      save.click();
    }};
    document.body.append(dialog);dialog.showModal();save.focus();
  });
}

export async function rasterExport(svg:string,width:number,height:number,targetWidth:number,format:'png'|'jpg',quality=95,signal?:AbortSignal):Promise<Uint8Array> {
  await cancellationPoint(signal);
  const size=rasterSize(width,height,targetWidth),canvas=document.createElement('canvas');
  canvas.width=size.width;canvas.height=size.height;
  // Размер декодируемого SVG тоже ограничен, а viewBox и мировая геометрия остаются прежними.
  const rasterSvg=svg.replace(/(<svg\b[^>]*\bwidth=")[^"]*(" height=")[^"]*(")/,(_match,before,middle,after)=>`${before}${size.width}${middle}${size.height}${after}`);
  const url=URL.createObjectURL(new Blob([rasterSvg],{type:'image/svg+xml'}));
  const image=new Image();
  try{
    image.src=url;await abortable(image.decode(),signal);
    const ctx=canvas.getContext('2d');if(!ctx)throw new Error(t('export.couldNotCreateTheImage'));
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    await cancellationPoint(signal);
    const blob=await abortable(new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error(t('export.couldNotSaveTheImage'))),format==='png'?'image/png':'image/jpeg',Math.max(10,Math.min(100,quality))/100)),signal);
    return new Uint8Array(await blob.arrayBuffer());
  }finally{image.src='';URL.revokeObjectURL(url);canvas.width=canvas.height=1;}
}

export async function browserPdf(svg:string,width:number,height:number,signal?:AbortSignal):Promise<void> {
  const frame=document.createElement('iframe');frame.style.cssText='position:fixed;width:1px;height:1px;left:-100px';
  document.body.append(frame);
  const doc=frame.contentDocument!,image=doc.createElement('img');
  const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
  image.src=url;doc.body.append(image);
  const style=doc.createElement('style');style.textContent=`@page{size:${width}px ${height}px;margin:0}html,body{margin:0;background:white}img{display:block;width:${width}px;height:${height}px}`;doc.head.append(style);
  try{await abortable(image.decode(),signal);checkCancelled(signal);frame.contentWindow!.focus();frame.contentWindow!.print();}
  finally{const clear=()=>{frame.remove();URL.revokeObjectURL(url);};if(signal?.aborted)clear();else window.setTimeout(clear,60000);}
}
