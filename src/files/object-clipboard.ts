// Копия — обычный SVG с параметрами Phaint. Вставка получает новые id/z и один шаг отмены.
import { t } from '../core/language.ts';
import type { App } from '../app.ts';
import { isPdfPage } from '../core/types.ts';
import { bboxUnion, matBBox } from '../core/geom.ts';
import { inheritImage, prepareObjects } from '../view/draw.ts';
import { openSvg } from './svg-import.ts';
export class ObjectClipboard {
  private app:App;
  busy=false;
  private copying:Promise<void>|null=null;
  constructor(app:App){this.app=app;}
  async copy(cut=false):Promise<void>{
    if(this.busy||this.app.input.blocked)return;
    this.app.input.finishCurrent();let objects=this.app.selection?.objects;
    if(!objects?.length){this.app.hud.toast(t('file.selectBeforeCopy'));return;}
    const generation=this.app.files.generation;
    this.busy=true;
    let done!:()=>void;this.copying=new Promise(resolve=>{done=resolve;});
    try{
      this.app.platform.clipboardCopy(true);
      if(this.app.vectorEraser.pending){
        objects=await this.app.vectorEraser.resolveSnapshot(objects);
        if(this.app.files.generation!==generation)return;
        if(!objects.length)return;
      }
      const data=this.app.files.selectionSnapshot(objects);data.grid={...data.grid,save:false};
      const svg=await this.app.files.worker.run<string>('svg',data);
      if(!await this.app.platform.writeClipboardSvg(svg))return;
      if(cut&&this.app.files.generation===generation){
        // За время записи в буфер объект мог измениться; новые версии не удаляем.
        const removed=objects.filter(o=>this.app.doc.get(o.id)===o);
        if(removed.length)this.app.history.commit({added:[],removed});
      }
      this.app.hud.toast(t(cut ? 'clipboard.cut' : 'clipboard.copied', {count:objects.length}));
    }catch(error){await this.app.platform.files.error(String(error));}finally{this.app.platform.clipboardCopy(false);this.busy=false;this.copying=null;done();}
  }
  async paste():Promise<void>{
    if(this.app.input.blocked||this.app.files.busy)return;
    const {app}=this,generation=app.files.generation,pos=app.input.position;
    const stale=()=>generation!==app.files.generation||app.input.blocked;
    const target=app.view.toWorld(pos?.x??app.view.width/app.view.dpr/2,pos?.y??app.view.height/app.view.dpr/2);
    if(this.copying)await this.copying;
    if(this.busy||app.files.busy||stale())return;
    app.input.finishCurrent();this.busy=true;
    try{
      const svg=await app.platform.readClipboardSvg();
      // Пока соседнее окно готовило копию, здесь могли открыть другой файл.
      if(stale())return;
      if(!svg){await app.pasteImage('free');return;}
      const data=await openSvg(svg,app.files.worker,app.settings.grid,app.view.width/app.view.dpr,app.view.height/app.view.dpr,{fitToWidth:false});
      if(!data.objects.length||stale())return;
      await prepareObjects(data.objects);
      if(stale())return;
      const matrix=app.view.matrix(),screen=data.objects.map(o=>matBBox(matrix,o.bbox)).reduce(bboxUnion);
      const anchor=app.view.toWorld(screen.minX/app.view.dpr,screen.minY/app.view.dpr),dx=target.x-anchor.x,dy=target.y-anchor.y;
      let z=app.doc.topZ();
      const groups=new Map<string,string>();
      const added=[...data.objects].sort((a,b)=>a.z-b.z).map(o=>{
        // В другом документе копия страницы использует собственный SVG из буфера.
        const ancestry=o.groups?.map(id=>{
          let copy=groups.get(id);
          if(!copy){copy=crypto.randomUUID();groups.set(id,copy);}
          return copy;
        });
        const next={...o,...(ancestry?{groups:ancestry}:{}),...(isPdfPage(o)?{pdfPage:undefined}:{}),id:app.doc.nextId(),z:z++,ox:o.ox+dx,oy:o.oy+dy,bbox:{minX:o.bbox.minX+dx,minY:o.bbox.minY+dy,maxX:o.bbox.maxX+dx,maxY:o.bbox.maxY+dy}};
        inheritImage(o,next);return next;
      });
      app.input.finishCurrent();app.history.commit({added,removed:[]});app.selectTool('select');app.selection!.showObjects(added);
      if(added.length>1)app.renderer.presentTogether();
    }catch(error){await app.platform.files.error(String(error));}finally{this.busy=false;}
  }
}
