// Пока движется ручка X, вращаем готовое изображение выделения. Соседние слои
// остаются на своих местах, а исходные векторы понадобятся для точного кадра при отрыве.
import type { Doc } from '../core/doc.ts';
import { bboxIntersects, bboxPad, bboxUnion, matMul, type BBox, type Mat, type Pt } from '../core/geom.ts';
import { usesMultiply, type Obj } from '../core/types.ts';
import { drawObj } from './draw.ts';
import type { Viewport } from './viewport.ts';

type Layer = {
  moving:boolean;
  objects:Obj[];
  snapshot?:{canvas:HTMLCanvasElement;x:number;y:number;scale:number};
};

// Совокупный бюджет временных холстов на жест, в пикселях устройства.
const MAX_PIXELS=8_000_000;
const MAX_SIDE=4096;

export class RotationPreview {
  matrix:Mat;
  private doc:Doc;
  private view:Viewport;
  private originals:readonly Obj[];
  private pivot:Pt;
  private version=-1;
  private layers:Layer[]=[];

  constructor(doc:Doc,view:Viewport,originals:readonly Obj[],pivot:Pt,matrix:Mat){
    this.doc=doc;this.view=view;this.originals=originals;this.pivot=pivot;this.matrix=matrix;
  }

  private prepare():void {
    const view=this.view,visible=view.worldBounds(),density=view.scale*view.dpr;
    const selected=new Set(this.originals.map(o=>o.id));
    const fixed=this.doc.query(visible).filter(o=>!selected.has(o.id));
    const radius=Math.hypot(Math.max(Math.abs(visible.minX-this.pivot.x),Math.abs(visible.maxX-this.pivot.x)),
      Math.max(Math.abs(visible.minY-this.pivot.y),Math.abs(visible.maxY-this.pivot.y)));
    const sweep={minX:this.pivot.x-radius,minY:this.pivot.y-radius,maxX:this.pivot.x+radius,maxY:this.pivot.y+radius};
    const objects=fixed.concat(this.originals.filter(o=>bboxIntersects(o.bbox,sweep))).sort((a,b)=>a.z-b.z);
    this.dispose();
    for(const o of objects){
      const moving=selected.has(o.id),last=this.layers.at(-1);
      // Multiply требует настоящего фона в этой точке порядка наложения.
      if(last&&last.moving===moving&&!usesMultiply(o)&&!usesMultiply(last.objects[0]))last.objects.push(o);
      else this.layers.push({moving,objects:[o]});
    }
    let remaining=MAX_PIXELS;
    // Разрешение сначала достаётся движущимся слоям. На холст выводим их в прежнем порядке z.
    const movingFirst=[...this.layers].sort((a,b)=>Number(b.moving)-Number(a.moving));
    for(const layer of movingFirst){
      const first=layer.objects[0];
      if(usesMultiply(first)||(layer.objects.length===1&&first.kind!=='svg'&&!first.erasures?.length))continue;
      const box=bboxPad(layer.objects.map(o=>o.bbox).reduce(bboxUnion),2/density);
      const limit:BBox=layer.moving?sweep:visible;
      const x=Math.max(box.minX,limit.minX),y=Math.max(box.minY,limit.minY);
      const w=Math.min(box.maxX,limit.maxX)-x,h=Math.min(box.maxY,limit.maxY)-y;
      if(w<=0||h<=0||remaining<=0)continue;
      const scale=Math.min(density,MAX_SIDE/w,MAX_SIDE/h,Math.sqrt(remaining/(w*h)));
      const canvas=document.createElement('canvas');
      canvas.width=Math.ceil(w*scale);canvas.height=Math.ceil(h*scale);
      remaining-=canvas.width*canvas.height;
      const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
      const m={a:scale,b:0,c:0,d:scale,e:-x*scale,f:-y*scale};
      for(const o of layer.objects)drawObj(ctx,o,m,m.e,m.f);
      layer.snapshot={canvas,x,y,scale};
    }
    this.version=view.version;
  }

  dispose():void {
    for(const {snapshot} of this.layers)if(snapshot)snapshot.canvas.width=0;
    this.layers=[];this.version=-1;
  }

  draw(ctx:CanvasRenderingContext2D):void {
    if(this.version!==this.view.version)this.prepare();
    const fixed=this.view.matrix(),moving=matMul(fixed,this.matrix);
    ctx.save();
    for(const layer of this.layers){
      const m=layer.moving?moving:fixed,image=layer.snapshot;
      if(image){
        ctx.setTransform(m.a,m.b,m.c,m.d,m.e,m.f);
        ctx.drawImage(image.canvas,image.x,image.y,image.canvas.width/image.scale,image.canvas.height/image.scale);
      }else for(const o of layer.objects)drawObj(ctx,o,m,m.e,m.f);
    }
    ctx.restore();
  }
}
