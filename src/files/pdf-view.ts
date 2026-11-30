// Чёткие видимые страницы PDF: обновление после остановки вида, до трёх изображений
// по 8 Мп. Во время письма новые операции откладываются. Документ и история не меняются.
import { t } from '../core/language.ts';
import type { App } from '../app.ts';
import { matrixScale } from './export-options.ts';
import type { PdfSource, PdfPageRef } from './pdf-types.ts';
import { isPdfPage } from '../core/types.ts';
import { setPdfImage } from '../view/draw.ts';
import { bboxIntersects } from '../core/geom.ts';
import type { PDFDocumentProxy } from 'pdfjs-dist';

export class PdfView {
  private app:App;
  private source:PdfSource;
  private pdf:Promise<PDFDocumentProxy>|null=null;
  private timer=0;
  private stopped=false;
  private busy=false;
  private cache=new Map<PdfPageRef,{image:ImageBitmap;density:number;id:number}>();
  constructor(app:App,source:PdfSource){this.app=app;this.source=source;this.schedule();}
  schedule():void {window.clearTimeout(this.timer);if(!this.stopped)this.timer=window.setTimeout(()=>void this.refresh(),180);}
  dispose():void {this.stopped=true;window.clearTimeout(this.timer);for(const [o,v] of this.cache){setPdfImage(o,null);v.image.close();}this.cache.clear();void this.pdf?.then(pdf=>pdf.loadingTask.destroy()).catch(()=>{});}
  private async refresh():Promise<void> {
    if(this.stopped)return;
    if(this.busy||this.app.input.drawing){this.schedule();return;}
    const {view,doc,renderer}=this.app,bounds=view.worldBounds();
    const pages=[...doc.values()].filter(isPdfPage).filter(o=>bboxIntersects(o.bbox,bounds)).slice(0,3);
    for(const [ref,v] of this.cache)if(!pages.some(p=>p.pdfPage===ref)){
      setPdfImage(ref,null);v.image.close();this.cache.delete(ref);
      const o=doc.get(v.id);if(o){renderer.tiles.onChange({added:[o],removed:[o],top:false});renderer.invalidateScene();}
    }
    this.busy=true;
    try{
      for(const o of pages){
        const density=Math.min(2**Math.ceil(Math.log2(view.scale*view.dpr*matrixScale(o.matrix))),Math.sqrt(8000000/(o.width*o.height)));
        const old=this.cache.get(o.pdfPage);if(old&&Math.abs(old.density-density)<.01)continue;
        const module=await import('./pdf-render.ts');if(this.stopped)break;
        this.pdf??=module.loadPdf(this.source);const pdf=await this.pdf;
        if(this.stopped)break;
        const canvas=await module.renderPage(pdf,o.pdfPage!.index,density,()=>!this.stopped&&this.app.input.drawing);
        const bitmap=await createImageBitmap(canvas);canvas.width=canvas.height=1;
        if(this.stopped){bitmap.close();break;}
        const current=doc.get(o.id);
        if(!current||!isPdfPage(current)||current.pdfPage!==o.pdfPage){bitmap.close();continue;}
        old?.image.close();this.cache.set(o.pdfPage,{image:bitmap,density,id:o.id});setPdfImage(o.pdfPage,bitmap);
        renderer.tiles.onChange({added:[current],removed:[current],top:false});renderer.invalidateScene();
      }
    }catch(error){if(!this.stopped)console.warn(t('debug.pdfPreview',{error:String(error)}));}
    finally{this.busy=false;}
  }
}
