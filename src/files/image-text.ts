// Ctrl+C: локальное распознавание одной выбранной картинки; документ и история не меняются.
import { t } from '../core/language.ts';
import type { App } from '../app.ts';
import { isCancelled } from '../core/cancel.ts';
import { forEachErasure } from '../core/erasures.ts';
import { isPdfPage, type ImageObj } from '../core/types.ts';
import { FileProcessing } from './processing.ts';

/** Капсулы с матрицей в долях ширины/высоты исходного изображения, как у clip. */
export function recognitionErasures(image:ImageObj):Float64Array|undefined {
  if(!image.erasures?.length)return;
  const {width,height}=image,marks=new Float64Array(image.erasures.length*11);
  let offset=0;
  forEachErasure(image.erasures,([x,y,u,v,r,a=1,b=0,c=0,d=1,e=0,f=0])=>{
    marks.set([x,y,u,v,r,a/width,b/height,c/width,d/height,e/width,f/height],offset);offset+=11;
  });
  return marks;
}

export class ImageText {
  private app:App;
  private processing:FileProcessing|null=null;
  private generation=0;

  constructor(app:App){this.app=app;}
  get busy():boolean{return this.processing!==null;}
  get selectedImage():ImageObj|undefined {
    const objects=this.app.selection?.objects,image=objects?.[0];
    return objects?.length===1 && image?.kind==='image' && !isPdfPage(image)?image:undefined;
  }

  cancel():boolean{return this.processing?.cancel()??false;}
  documentChanged():void {
    if(this.processing && this.generation!==this.app.files.generation)this.cancel();
  }

  async copy():Promise<void> {
    const {app}=this;
    if(this.busy || app.input.blocked || app.files.busy || app.clipboard.busy ||
      document.activeElement?.closest('input,textarea,select,[contenteditable],dialog'))return;
    app.input.finishCurrent();
    const image=this.selectedImage;
    if(!image){
      app.hud.toast(t('file.selectImageForOcr'));return;
    }
    const processing=this.processing=new FileProcessing(t('file.recognizingText'),t('file.textRecognition'));
    this.generation=app.files.generation;
    try{
      const result=await app.platform.copyImageText({source:image.source,erasures:recognitionErasures(image),
        ...(image.clip?{clip:image.clip.flatMap(p=>[p.x/image.width,p.y/image.height])}:{})},processing.signal);
      processing.signal.throwIfAborted();
      app.hud.toast({copied:t('file.textCopied'),empty:t('file.noTextFoundInTheImage'),
        superseded:t('file.ocrCopySuperseded'),cancelled:t('file.textRecognitionCanceled')}[result]);
    }catch(error){
      if(isCancelled(error))app.hud.toast(t('file.textRecognitionCanceled'));
      else{
        const message=(error instanceof Error?error.message:String(error)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'');
        await app.platform.files.error(message);
      }
    }finally{processing.close();this.processing=null;}
  }
}
