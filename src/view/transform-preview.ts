// Предпросмотр переноса, размера и поворота в X. Кэшируем соседние объекты одного слоя,
// чтобы каждый кадр сразу показывал новое положение всего выделения.
import type { Doc } from '../core/doc.ts';
import { bboxIntersects, bboxPad, bboxUnion, matBBox, matInvert, matMul, type BBox, type Mat } from '../core/geom.ts';
import { usesMultiply, type Obj } from '../core/types.ts';
import type { GridSettings } from '../core/settings.ts';
import { transformObject } from '../core/transform.ts';
import { drawObj } from './draw.ts';
import { drawBackground } from './grid.ts';
import type { TileCache } from './tiles.ts';
import type { Viewport } from './viewport.ts';

type Layer = {
  space:'fixed'|'moving'|'reshaped';
  objects:Obj[];
  snapshot?:{canvas:HTMLCanvasElement;x:number;y:number;scale:number};
};
interface Refinement {pose:Mat;version:number;grid:string;timer:number;canvas?:HTMLCanvasElement;ready:boolean}

export const BULK_TRANSFORM_COUNT=64;
// Бюджет снимков слоёв и предельное разрешение одного уточняющего кадра.
const MAX_PIXELS=8_000_000;
const MAX_SIDE=4096;

function intersect(a:BBox,b:BBox):BBox {
  return {minX:Math.max(a.minX,b.minX),minY:Math.max(a.minY,b.minY),maxX:Math.min(a.maxX,b.maxX),maxY:Math.min(a.maxY,b.maxY)};
}

export class TransformPreview {
  matrix:Mat;
  private doc:Doc;
  private view:Viewport;
  private originals:readonly Obj[];
  private ids!:Set<number>;
  private bounds!:BBox;
  private resizing:boolean;
  private coverage:BBox|null=null;
  private margin=.5;
  private fixedCoverage:BBox|null=null;
  private fixedBounds:BBox|null=null;
  private separate=false;
  private density=0;
  private layers:Layer[]=[];
  private bulkWidth?:boolean;
  private refinement?:Refinement;

  constructor(doc:Doc,view:Viewport,originals:readonly Obj[],matrix:Mat,resizing:boolean,bulkWidth?:boolean){
    this.doc=doc;this.view=view;this.originals=originals;this.matrix=matrix;this.resizing=resizing;
    if(bulkWidth!==undefined&&originals.some(o=>o.kind==='stroke'&&!o.marker))this.bulkWidth=bulkWidth;
  }

  /** При мелких шагах стрелками оставляем меньший запас для движения. Так при
   * 1280 × 820 и 2× снимок помещается в 8 Мп в масштабе готовых плиток. */
  static forNudge(doc:Doc,view:Viewport,objects:readonly Obj[],matrix:Mat):TransformPreview {
    const preview=new TransformPreview(doc,view,objects,matrix,false);
    preview.margin=.15;
    return preview;
  }

  get prepared():boolean {return this.coverage!==null;}

  private prepare(visible:BBox,source:BBox,density:number,tiles:TileCache):void {
    this.dispose();
    // Запас позволяет вести картинку через экран без пересборки на каждом отсчёте.
    const mx=(source.maxX-source.minX)*this.margin,my=(source.maxY-source.minY)*this.margin;
    const coverage={minX:source.minX-mx,minY:source.minY-my,maxX:source.maxX+mx,maxY:source.maxY+my};
    this.fixedCoverage=bboxPad(visible,192/(this.view.scale*this.view.dpr));
    const fixed=this.doc.query(this.fixedCoverage).filter(o=>!this.ids.has(o.id));
    this.fixedBounds=fixed.length?fixed.reduce((b,o)=>bboxUnion(b,o.bbox),fixed[0].bbox):null;
    const moving=this.originals.filter(o=>this.resizing&&o.kind==='stroke'&&!o.marker||bboxIntersects(o.bbox,coverage));
    this.separate=!this.resizing&&this.bulkWidth===undefined&&!!this.fixedBounds&&!bboxIntersects(this.fixedBounds,matBBox(this.matrix,this.bounds));
    // Раздвижение вниз часто оставляет две непересекающиеся области даже при чередующихся z.
    const byZ=(a:Obj,b:Obj)=>a.z-b.z;
    const objects=this.separate?fixed.sort(byZ).concat(moving.sort(byZ)):fixed.concat(moving).sort(byZ);
    for(const o of objects){
      const moving=this.ids.has(o.id);
      // Своя ручка и фигуры сохраняют толщину или пересчитывают её по площади.
      // При растяжении их точные контуры уже находятся в документе.
      const reshaped=moving&&this.resizing&&o.kind==='stroke'&&!o.marker;
      const space=reshaped?'reshaped':moving?'moving':'fixed';
      const last=this.layers.at(-1);
      // Multiply требует настоящего фона в этой точке порядка наложения.
      if(last&&last.space===space&&!usesMultiply(o)&&!usesMultiply(last.objects[0]))last.objects.push(o);
      else this.layers.push({space,objects:[o]});
    }
    let remaining=MAX_PIXELS;
    // Разрешение сначала достаётся движущимся слоям. На холст выводим их в прежнем порядке z.
    const movingFirst=[...this.layers].sort((a,b)=>Number(b.space==='moving')-Number(a.space==='moving'));
    for(const layer of movingFirst){
      const first=layer.objects[0];
      // Один растр уже декодирован. Сложный внешний путь также стоит растеризовать один раз.
      const direct=layer.objects.length===1&&(first.kind==='image'||first.kind==='stroke')&&!first.erasures?.length;
      if(layer.space==='reshaped'||usesMultiply(first)||direct)continue;
      const moving=layer.space==='moving',target=moving?density:this.view.scale*this.view.dpr;
      const bounds=bboxPad(layer.objects.map(o=>o.bbox).reduce(bboxUnion),2/target);
      const box=intersect(bounds,moving?coverage:this.fixedCoverage);
      const w=box.maxX-box.minX,h=box.maxY-box.minY;
      if(w<=0||h<=0||remaining<=0)continue;
      const tileScale=this.view.scale*this.view.dpr;
      const bulk=layer.objects.length>=BULK_TRANSFORM_COUNT&&this.doc.get(first.id)===first;
      const preferred=bulk&&target>=tileScale*.75&&target<=tileScale*1.5?tileScale:target;
      const scale=Math.min(preferred,MAX_SIDE/w,MAX_SIDE/h,Math.sqrt(remaining/(w*h)));
      const px=Math.floor(box.minX*scale),py=Math.floor(box.minY*scale),x=px/scale,y=py/scale;
      const canvas=document.createElement('canvas');
      canvas.width=Math.ceil(box.maxX*scale)-px;canvas.height=Math.ceil(box.maxY*scale)-py;
      remaining-=canvas.width*canvas.height;
      const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
      const m={a:scale,b:0,c:0,d:scale,e:-px,f:-py};
      const snapped={minX:x,minY:y,maxX:x+canvas.width/scale,maxY:y+canvas.height/scale};
      if(!bulk||!tiles.copyInk(ctx,snapped,m,layer.objects))for(const o of layer.objects)drawObj(ctx,o,m,m.e,m.f);
      layer.snapshot={canvas,x,y,scale};
    }
    this.coverage=coverage;this.density=density;
  }

  dispose():void {
    this.stopRefinement();
    for(const {snapshot} of this.layers)if(snapshot)snapshot.canvas.width=0;
    this.layers=[];this.coverage=null;this.fixedCoverage=null;this.fixedBounds=null;
  }

  stopRefinement(keepReady=false):void {
    const job=this.refinement;
    if(!job||keepReady&&job.ready)return;
    window.clearTimeout(job.timer);
    if(job.canvas)job.canvas.width=0;
    this.refinement=undefined;
  }

  /** При остановке пера возвращаем точные контуры ручки и наконечников, пока жест ещё
   * открыт. Собираем кадр небольшими порциями и показываем его целиком. */
  private refine(grid:GridSettings,redraw:()=>void):void {
    const view=this.view,pose=this.matrix,width=this.bulkWidth;
    if(width===undefined)return;
    const key=grid.enabled+' '+grid.step,previous=this.refinement;
    if(previous?.pose===pose&&previous.version===view.version&&previous.grid===key)return;
    this.stopRefinement();
    const job:Refinement={pose,version:view.version,grid:key,timer:0,ready:false};
    this.refinement=job;
    job.timer=window.setTimeout(()=>{
      if(this.refinement!==job||view.version!==job.version||pose!==this.matrix)return;
      const canvas=job.canvas=document.createElement('canvas');
      const ratio=Math.min(1,Math.sqrt(MAX_PIXELS/(view.width*view.height)));
      canvas.width=Math.ceil(view.width*ratio);canvas.height=Math.ceil(view.height*ratio);
      const g=canvas.getContext('2d',{alpha:false,willReadFrequently:true})!;
      const fixed=matMul({a:ratio,b:0,c:0,d:ratio,e:0,f:0},view.matrix()),moving=matMul(fixed,pose),visible=view.worldBounds();
      const objects=this.doc.query(visible).filter(o=>!this.ids.has(o.id)).concat(this.originals).sort((a,b)=>a.z-b.z);
      drawBackground(g,{width:canvas.width,height:canvas.height,scale:view.scale,dpr:view.dpr*ratio,
        rotSteps:view.rotSteps,matrix:()=>fixed,worldBounds:()=>visible},grid);
      let at=0;
      const step=()=>{
        if(this.refinement!==job||view.version!==job.version||pose!==this.matrix)return;
        const until=performance.now()+4;
        while(at<objects.length){
          let o=objects[at++],m=fixed;
          if(this.ids.has(o.id)){
            if(o.kind==='stroke'&&!o.marker)o=transformObject(o,pose,width);
            else m=moving;
          }
          if(bboxIntersects(visible,m===fixed?o.bbox:matBBox(pose,o.bbox)))drawObj(g,o,m,m.e,m.f);
          if(at%16===0){g.getImageData(0,0,1,1);if(performance.now()>=until)break;}
        }
        if(at<objects.length)job.timer=window.setTimeout(step,8);
        else{job.ready=true;redraw();}
      };
      step();
    },120);
  }

  draw(ctx:CanvasRenderingContext2D,tiles:TileCache,grid:GridSettings,redraw?:()=>void):void {
    // Быстрое нажатие стрелки заканчивается до первого кадра. Для него снимок не нужен.
    this.ids??=new Set(this.originals.map(o=>o.id));
    this.bounds??=this.originals.map(o=>o.bbox).reduce(bboxUnion);
    const fixed=this.view.matrix(),moving=matMul(fixed,this.matrix),visible=this.view.worldBounds();
    const source=matBBox(matInvert(moving),{minX:0,minY:0,maxX:this.view.width,maxY:this.view.height});
    const density=Math.max(Math.hypot(moving.a,moving.b),Math.hypot(moving.c,moving.d));
    const needed=intersect(this.bounds,source),c=this.coverage,f=this.fixedCoverage;
    // Новая часть большого SVG может войти в кадр после переноса, уменьшения или отражения.
    if(!c||!f||visible.minX<f.minX||visible.minY<f.minY||visible.maxX>f.maxX||visible.maxY>f.maxY||density>this.density*2||
      (this.separate&&this.fixedBounds&&bboxIntersects(this.fixedBounds,matBBox(this.matrix,this.bounds)))||
      (bboxIntersects(this.bounds,source)&&(needed.minX<c.minX||needed.minY<c.minY||needed.maxX>c.maxX||needed.maxY>c.maxY))){
      this.prepare(visible,source,density,tiles);
    }
    if(redraw)this.refine(grid,redraw);
    const job=this.refinement;
    if(job?.ready&&job.canvas&&job.pose===this.matrix&&job.version===this.view.version&&job.grid===grid.enabled+' '+grid.step){
      ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(job.canvas,0,0,this.view.width,this.view.height);ctx.restore();return;
    }
    ctx.save();
    for(const layer of this.layers){
      const m=layer.space==='moving'?moving:fixed,image=layer.snapshot;
      if(image){
        ctx.setTransform(m.a,m.b,m.c,m.d,m.e,m.f);
        ctx.drawImage(image.canvas,image.x,image.y,image.canvas.width/image.scale,image.canvas.height/image.scale);
      }else for(const o of layer.objects){
        const current=layer.space==='reshaped'?this.doc.get(o.id):o;
        if(current)drawObj(ctx,current,m,m.e,m.f);
      }
    }
    ctx.restore();
  }
}
