// Исходные PDF-потоки не переписываются: поверх страниц добавляется прозрачная
// векторная форма. В длинном листе оригиналы вложены как PDF-формы, без растеризации.
import { t } from '../core/language.ts';
import { PDFDocument, PDFDict, PDFRawStream, PDFName, concatTransformationMatrix, drawObject, popGraphicsState, pushGraphicsState, setGraphicsState, moveTo, lineTo, closePath, clipEvenOdd, endPath, rgb, type PDFPage, type PDFEmbeddedPage } from 'pdf-lib';
import { matInvert, matMul, type Mat } from '../core/geom.ts';
import type { PdfExportRequest, PdfLayer, PdfPagePlacement, PdfPaperExport } from './pdf-types.ts';
import { eraserClipPolygons } from './eraser-clip.ts';
import { matrixScale } from './export-options.ts';
import { fromBase64 } from './binary.ts';

export interface PdfComposition { request:PdfExportRequest|PdfPaperExport; overlays:Array<Uint8Array|null> }
function drawForm(page:PDFPage,form:PDFEmbeddedPage,m:Mat,multiply=false):void {
  const name=page.node.newXObject('Phaint',form.ref);
  const blend=multiply?[setGraphicsState(page.node.newExtGState('Marker',page.doc.context.obj({Type:'ExtGState',BM:'Multiply'})))]:[];
  page.pushOperators(pushGraphicsState(),...blend,concatTransformationMatrix(m.a,m.b,m.c,m.d,m.e,m.f),drawObject(name),popGraphicsState());
}
const identity: [number,number,number,number,number,number]=[1,0,0,1,0,0];
/** Chromium печатает SVG изолированно: режим маркера переносим на фон исходного PDF.
 * Отдельная копия страницы не даёт изменить общие ресурсы обычного пера. */
function multiplyStates(doc:PDFDocument):void {
  const seen=new Set<PDFDict>();
  const visit=(dict:PDFDict):void=>{
    if(seen.has(dict))return;seen.add(dict);
    const states=dict.lookupMaybe(PDFName.of('ExtGState'),PDFDict);
    if(states)for(const key of states.keys())states.lookup(key,PDFDict).set(PDFName.of('BM'),PDFName.of('Multiply'));
    for(const [,value] of dict.entries())if(value instanceof PDFDict)visit(value);
  };
  for(const [,object] of doc.context.enumerateIndirectObjects()){
    if(object instanceof PDFDict)visit(object);else if(object instanceof PDFRawStream)visit(object.dict);
  }
}
async function embedOverlays(doc:PDFDocument,bytes:Uint8Array|null|undefined,layers?:PdfLayer[]):Promise<Array<{form:PDFEmbeddedPage;multiply:boolean;z:number}>> {
  if(!bytes)return [];
  const overlay=await PDFDocument.load(bytes);
  if(layers&&overlay.getPageCount()!==layers.length)throw new Error(t('error.pdfOverlay'));
  const result:Array<{form:PDFEmbeddedPage;multiply:boolean;z:number}>=[];
  for(let i=0;i<overlay.getPageCount();i++){
    const multiply=layers?.[i]?.multiply===true;
    let page=overlay.getPage(i);
    if(multiply){const isolated=await PDFDocument.create();[page]=await isolated.copyPages(overlay,[i]);isolated.addPage(page);multiplyStates(isolated);}
    result.push({form:await doc.embedPage(page),multiply,z:layers?.[i]?.z??Infinity});
  }
  return result;
}
function pagePose(p:PdfPagePlacement):Mat {
  return p.matrix??{a:1,b:0,c:0,d:1,e:p.x,f:p.y};
}

function clipPolygons(page:PDFPage,polygons:readonly number[][]):void {
  for(const points of polygons){
    page.pushOperators(moveTo(points[0],points[1]));
    for(let i=2;i<points.length;i+=2)page.pushOperators(lineTo(points[i],points[i+1]));
    page.pushOperators(closePath());
  }
  page.pushOperators(clipEvenOdd(),endPath());
}

function pageBox(page:PDFPage) {
  const {x,y,width,height}=page.getCropBox();
  return {left:x,bottom:y,right:x+width,top:y+height};
}

/** Бумага и исходные потоки получают одну матрицу и одну маску в локальных координатах. */
async function drawOriginal(doc:PDFDocument,target:PDFPage,original:PDFPage,p:PdfPagePlacement,local:Mat,form?:PDFEmbeddedPage):Promise<void> {
  const cut=p.erasures?.length?eraserClipPolygons({minX:0,minY:0,maxX:p.width,maxY:p.height},p.erasures,matrixScale(pagePose(p))):undefined;
  if(cut&&!cut.length)return;
  target.pushOperators(pushGraphicsState(),concatTransformationMatrix(local.a,local.b,local.c,local.d,local.e,local.f));
  if(p.clip)clipPolygons(target,[p.clip.flatMap(v=>[v.x,v.y])]);
  if(cut)clipPolygons(target,cut);
  target.drawRectangle({x:0,y:0,width:p.width,height:p.height,color:rgb(1,1,1)});
  if(original.node.Contents()){
    drawForm(target,form??await doc.embedPage(original,pageBox(original),identity),p.page.transform);
  }
  target.pushOperators(popGraphicsState());
}

export async function composePdf({request:r,overlays}:PdfComposition):Promise<Uint8Array> {
  if('paper' in r){
    const doc=await PDFDocument.create();
    for(const [i,p] of r.paper.entries()){
      const page=doc.addPage([p.width,p.height]);
      for(const {form,multiply} of await embedOverlays(doc,overlays[i],p.layers)){
        drawForm(page,form,{a:p.width/form.width,b:0,c:0,d:p.height/form.height,e:0,f:0},multiply);
      }
    }
    return doc.save({useObjectStreams:true});
  }
  const bytes=fromBase64(r.source.data),source=await PDFDocument.load(bytes);
  if(r.layout==='pages'){
    const whole=r.pages.length===source.getPageCount()&&r.pages.every((p,i)=>p.page.index===i);
    const doc=whole?source:await PDFDocument.create();
    const targets=whole?doc.getPages():await doc.copyPages(source,r.pages.map(p=>p.page.index));
    if(!whole)for(const page of targets)doc.addPage(page);
    let original=source;
    for(const [i,p] of r.pages.entries()){
      const page=targets[i],z=p.z??-Infinity,forms=await embedOverlays(doc,overlays[i],p.layers);
      const local=matInvert(p.page.transform),world=matMul(local,matInvert(pagePose(p)));
      const area=p.area??{minX:p.x,minY:p.y,maxX:p.x+p.width,maxY:p.y+p.height};
      const overlay=(f:typeof forms[number])=>drawForm(page,f.form,matMul(world,{
        a:(area.maxX-area.minX)/f.form.width,b:0,c:0,d:-(area.maxY-area.minY)/f.form.height,e:area.minX,f:area.maxY,
      }),f.multiply);
      if(p.erasures?.length||p.clip||forms.some(f=>f.z<z)){
        // Остальные страницы сохраняют исходные потоки, размеры, CropBox и поворот.
        if(original===doc)original=await PDFDocument.load(bytes);
        page.node.delete(PDFName.of('Contents'));
        for(const f of forms)if(f.z<z)overlay(f);
        await drawOriginal(doc,page,original.getPage(p.page.index),p,local);
      }
      for(const f of forms)if(f.z>=z)overlay(f);
    }
    return doc.save({useObjectStreams:true});
  }
  const doc=await PDFDocument.create();doc.setTitle(r.source.name.replace(/\.pdf$/i,''));doc.setCreator('Phaint');
  const factor=Math.min(1,14400/Math.max(r.bounds.width,r.bounds.height));
  const forms=await embedOverlays(doc,overlays[0],r.layers),first=forms[0]?.form;
  const width=first?.width??r.bounds.width*factor*.75,height=first?.height??r.bounds.height*factor*.75;
  const page=doc.addPage([width,height]);
  const sx=width/r.bounds.width,sy=height/r.bounds.height;
  const world:Mat={a:sx,b:0,c:0,d:-sy,e:-r.bounds.x*sx,f:(r.bounds.y+r.bounds.height)*sy};
  if(r.grid){
    const step=r.grid.step,color=rgb(201/255,213/255,230/255),thickness=.5*Math.min(sx,sy);
    const count=(r.bounds.width+r.bounds.height)/step;
    if(count>200000)throw new Error(t('error.pdfGridLines'));
    for(let x=Math.ceil(r.bounds.x/step)*step;x<=r.bounds.x+r.bounds.width;x+=step){const px=(x-r.bounds.x)*sx;page.drawLine({start:{x:px,y:0},end:{x:px,y:height},thickness,color});}
    for(let y=Math.ceil(r.bounds.y/step)*step;y<=r.bounds.y+r.bounds.height;y+=step){const py=(r.bounds.y+r.bounds.height-y)*sy;page.drawLine({start:{x:0,y:py},end:{x:width,y:py},thickness,color});}
    page.drawRectangle({x:0,y:0,width,height,borderColor:rgb(158/255,175/255,201/255),borderWidth:1.5*Math.min(sx,sy)});
  }
  // В одном вызове embedPages общие картинки и шрифты копируются один раз.
  // Страницы с маской могут оказаться полностью стёртыми. Их вкладываем после проверки в drawOriginal.
  const originals=[...new Set(r.pages.filter(p=>!p.erasures?.length).map(p=>source.getPage(p.page.index)))]
    .filter(page=>page.node.Contents());
  const embedded=await doc.embedPages(originals,originals.map(pageBox),originals.map(()=>identity));
  const shared=new Map(originals.map((page,i)=>[page,embedded[i]]));
  const layers=[...r.pages.map(p=>({z:p.z??-Infinity,page:p})),...forms].sort((a,b)=>a.z-b.z);
  for(const layer of layers){
    if('page' in layer){
      const p=layer.page,original=source.getPage(p.page.index);
      await drawOriginal(doc,page,original,p,matMul(world,pagePose(p)),shared.get(original));
    }else drawForm(page,layer.form,{a:1,b:0,c:0,d:1,e:0,f:0},layer.multiply);
  }
  return doc.save({useObjectStreams:true});
}
