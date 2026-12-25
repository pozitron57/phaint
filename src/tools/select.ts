// X и Alt+X: временная группа, рамка, перенос, размер, отражение, поворот, порядок и ручки фигур.
import type { App } from '../app.ts';
import type { Obj, StrokeObj } from '../core/types.ts';
import { PEN_MIN, WIDTH_MIN } from '../core/brush.ts';
import { makeStroke, isLocked, isMarker, strokeBBox } from '../core/types.ts';
import { bboxUnion, matApply, matBBox, matInvert, matMul, type BBox, type Mat, type Pt } from '../core/geom.ts';
import { around, rotation, transformObject } from '../core/transform.ts';
import { arrowHeads, coordinateAxes, identity, negativeAxisSign, rebuildShape, scaleDash, withArrowHeadCount, withShapeBounds, type ShapeData } from '../core/shapes.ts';
import { inheritImage } from '../view/draw.ts';
import { ObjectPicker, PICK_RADIUS } from '../view/pick.ts';
import { BULK_TRANSFORM_COUNT, TransformPreview } from '../view/transform-preview.ts';
import type { DocChange } from '../core/doc.ts';
import type { PenSample, Tool } from './tool.ts';
import { bendable, nextControlIndex, drawBezierControls, withoutControlAt } from './bezier.ts';
import type { KeyLike } from '../core/actions.ts';
import { reorderObjects, type ObjectOrder } from '../core/order.ts';
import { ImageSnap } from '../core/image-snap.ts';
import { cellTarget, gridSnap, lineTarget, snapPoint, snapSegment, snapSineAmplitude, snapSinePeriod, usesCellTargets } from '../core/snap.ts';
import { selectionMoveAnchor } from '../view/move-anchor.ts';
import { enclosedObjects, includeGroupMembers, selectionUnit, withoutOuterGroup } from '../core/groups.ts';
import { recoloredPaint, recolorSvg } from '../files/svg-edit.ts';
import { splitSvgText } from '../files/svg-letters.ts';
import { dragPvScale, fitPvArc, pvPoint } from '../core/pv.ts';
import { drawPvControls, pvEnd } from './pv.ts';

const HANDLE_DRAG_THRESHOLD = 5; // допуск для щелчка по отдельным ручкам, в экранных пикселях
const SMALL_SELECTION = 48; // по большей стороне экранной рамки
const smallSelection=(b:BBox)=>Math.max(b.maxX-b.minX,b.maxY-b.minY)<=SMALL_SELECTION;
type Mode = 'none'|'box'|'move'|'resize'|'rotate'|'pivot'|'amplitude'|'period'|'length'|'bend'|'endpoint'|'startpoint'|'control1'|'control2'|'curve'|'axisX'|'axisY'|'axisNegX'|'axisNegY'|'pvScale';
type Handle = {name:Mode;point:Pt;corner?:number;anchor?:Pt;tip?:Pt};
const pvHandle = (h:Handle) => h.name==='startpoint'||h.name==='endpoint'||h.name==='pvScale';
/** Пока полуось короткая, квадрат вынесен за ноль на постоянное экранное расстояние. */
function negativeAxisGrip(s:ShapeData,axis:'x'|'y',zoom:number) {
  const m=s.frame,scale=axis==='x'?Math.hypot(m.a,m.b):Math.hypot(m.c,m.d);
  const length=s.negativeAxes?.[axis]??0;
  return {length,scale,sign:negativeAxisSign(s,axis),grip:Math.max(length,18/(zoom*scale))};
}
function sameTransform(a:Mat,b:Mat,zoom:number):boolean {
  return Math.abs(a.a-b.a)+Math.abs(a.b-b.b)+Math.abs(a.c-b.c)+Math.abs(a.d-b.d)<1e-10
    &&(Math.abs(a.e-b.e)+Math.abs(a.f-b.f))*zoom<1e-6;
}
function withStrokeColor(o:StrokeObj,color:string):StrokeObj {
  if(o.color===color)return o;
  const next={...o,color};inheritImage(o,next);return next;
}
export class SelectTool implements Tool {
  readonly id='select';
  dragMode:'object'|'box'='object';
  objects:readonly Obj[]=[];
  private moveStarted=false;
  private imageSnap:ImageSnap|null=null;
  private moveAnchor?:{point:Pt|null;external:boolean;cells:boolean};
  private lastResize:Mat|null=null;
  get selected():Obj|null{return this.objects[0]??null;}
  private app:App;
  private mode:Mode='none';
  get boxCursor():boolean {
    if(this.mode!=='none')return this.mode==='box';
    return this.dragMode==='box'&&!this.app.input.held('gesture.addSelection');
  }
  private start:Pt={x:0,y:0};
  private last:Pt={x:0,y:0};
  private originals:readonly Obj[]=[];
  private transformPreview:TransformPreview|null=null;
  private applyingPose=false;
  private boxCache?:{objects:readonly Obj[];version:number;pose:Mat|undefined;box:BBox};
  private get bulk():boolean {return this.originals.length>=BULK_TRANSFORM_COUNT;}
  private rotated:readonly Obj[]|null=null;
  private box:BBox|null=null;
  private corner=0;
  private group:object={};
  private keyMove:{code:string;group:object;preview?:TransformPreview}|null=null;
  private modifySelection=false;
  private removeOnClick?:string|number;
  private pivot:Pt|null=null;
  private showSmallPivot=false;
  private initialPivot:Pt|null=null;
  private initialManualPivot=false;
  private pivotOffset:Pt={x:0,y:0};
  private pivotSnap:Pt|null=null;
  private pivotSnapped=false;
  private replacing:'selection'|'order'|null=null;
  private curveIndex=0;
  private pvScaleOffset?:Pt;
  private picker=new ObjectPicker();
  constructor(app:App){this.app=app;}
  show(o:Obj|null):void{this.showObjects(o?[o]:[]);}
  showObjects(objects:Obj[]):void{this.set(includeGroupMembers(objects,this.app.doc.values()));}
  selectAll():void{this.set([...this.app.doc.values()]);}
  private set(objects:readonly Obj[],resetPivot=true):void{
    if(resetPivot&&this.keyMove){
      this.finishNudge();
      // Новое выделение могли собрать до фиксации сдвига прежнего.
      objects=objects.map(o=>this.app.doc.get(o.id)??o);
    }
    // После переноса список может быть общим с историей. При следующем
    // сдвиге её бюджет учтёт тот же массив без повторного обхода штрихов.
    if(objects.some(isLocked))objects=objects.filter(o=>!isLocked(o));
    this.boxCache=undefined;this.objects=objects;if(resetPivot){this.showSmallPivot=false;this.pivot=null;this.pivotSnap=null;this.pivotSnapped=false;}
    const o=objects.length===1?objects[0]:null;
    this.app.renderer.prepareEdit(o?.kind==='stroke'&&o.shape&&!o.marker?o:null);
    if(resetPivot)this.app.renderer.tiles.prepareSelection(objects);
    this.app.renderer.setLive(objects.length||this.mode==='box'?this.draw:null);this.app.toolbar.update();
    this.app.panels.brush.selectionChanged();
  }
  private updatedSelection(change:DocChange):readonly Obj[] {
    // Undo и Redo сдвига всего выделения уже содержат объекты в нужном порядке.
    if(change.removed===this.objects && change.added.length===this.objects.length &&
      change.added.every((o,i)=>o.id===this.objects[i].id&&o.groups===this.objects[i].groups))return change.added;
    // В Doc уже лежат итоговые версии. Undo мог вернуть группу, пока
    // после разгруппировки была выбрана лишь одна её деталь.
    const objects:Obj[]=[];let restored=false;
    for(const o of this.objects){
      const current=this.app.doc.get(o.id);
      if(!current)continue;
      objects.push(current);
      const group=current.groups?.[0];
      if(group&&group!==o.groups?.[0])restored=true;
    }
    return restored?includeGroupMembers(objects,this.app.doc.values()):objects;
  }
  changed(change:DocChange):void {
    if(this.applyingPose||this.replacing==='selection'&&!this.transformPreview)return;
    if(change.reset){
      this.keyMove=null;
      this.transformPreview=null;this.rotated=null;this.mode='none';this.imageSnap=null;this.set([]);return;
    }
    if(!this.replacing&&!this.keyMove?.preview)this.finishNudge();
    if(!this.objects.length)return;
    const preview=this.transformPreview;
    if(!this.replacing&&!preview&&!this.keyMove?.preview)this.pivot=null;
    const objects=this.updatedSelection(change);
    this.set(objects,false);
    if(this.keyMove?.preview){
      // Worker мог уточнить контур или удалить его во время удержания клавиши.
      const {matrix}=this.keyMove.preview;
      if(this.objects.length)this.keyMove.preview=TransformPreview.forNudge(this.app.doc,this.app.view,this.objects,matrix);
      else this.keyMove=null;
      this.app.renderer.setTransformPreview(this.keyMove?.preview??null);
      return;
    }
    if(!preview)return;
    // Например, обновилась соседняя страница PDF. Следующий кадр заново соберёт фон.
    const removed=new Set(change.removed.map(o=>o.id));
    if(!this.originals.some(o=>removed.has(o.id))){preview.dispose();return;}
    this.transformPreview=null;this.rotated=null;this.app.renderer.setTransformPreview(null);
    if(objects.length!==this.originals.length){this.mode='none';this.imageSnap=null;return;}
    this.originals=objects;
    if(this.bulk||this.mode==='rotate'){this.previewTransform(preview.matrix);return;}
    // Отдельная правка выделения (например, новый цвет) уже записана в текущем положении.
    // Продолжаем жест от последнего отсчёта пера и показываем правку сразу.
    this.box=this.screenBox(objects)!;this.start=this.last;this.moveAnchor=undefined;this.lastResize=null;
    this.imageSnap=ImageSnap.forSelection(objects);
    this.initialPivot=this.pivot;this.initialManualPivot=this.pivot!==null;
    if(this.mode==='resize'){
      const left=this.last.x<(this.box.minX+this.box.maxX)/2,top=this.last.y<(this.box.minY+this.box.maxY)/2;
      this.corner=top?(left?0:1):(left?3:2);
    }
    this.transformPreview=new TransformPreview(this.app.doc,this.app.view,objects,identity(),this.mode==='resize');
    this.app.renderer.setTransformPreview(this.transformPreview);
  }
  private screenBox(explicit?:readonly Obj[]):BBox|null {
    const b=this.baseScreenBox(explicit),shift=this.keyMove?.preview?.matrix;
    if(!b||explicit||!shift)return b;
    // У всех объектов один сдвиг: зажата стрелка, пересчитываем только смещение рамки.
    const view=this.app.view,p=matApply(view.linear(),shift.e,shift.f),x=p.x/view.dpr,y=p.y/view.dpr;
    return {minX:b.minX+x,maxX:b.maxX+x,minY:b.minY+y,maxY:b.maxY+y};
  }
  private baseScreenBox(explicit?:readonly Obj[]):BBox|null {
    const objects=explicit??this.rotated??this.objects;
    if(!objects.length)return null;
    const view=this.app.view,pose=!explicit&&this.bulk?this.transformPreview?.matrix:undefined;
    const cached=this.boxCache;
    if(cached?.objects===objects&&cached.version===view.version&&cached.pose===pose)return cached.box;
    const m=pose?matMul(view.matrix(),pose):view.matrix();
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for(const o of objects){
      const b=matBBox(m,o.bbox);
      minX=Math.min(minX,b.minX);minY=Math.min(minY,b.minY);maxX=Math.max(maxX,b.maxX);maxY=Math.max(maxY,b.maxY);
    }
    const d=view.dpr,box={minX:minX/d,minY:minY/d,maxX:maxX/d,maxY:maxY/d};
    if(!explicit)this.boxCache={objects,version:view.version,pose,box};
    return box;
  }
  private center():Pt {
    if(this.mode==='rotate'&&this.transformPreview&&this.initialPivot)return this.initialPivot;
    if(this.pivot)return this.pivot;
    const o=this.selected;
    if(this.objects.length===1&&o?.kind==='stroke'&&o.shape?.kind==='coordinates'){
      const p=matApply(o.shape.frame,0,0);return {x:o.ox+p.x,y:o.oy+p.y};
    }
    const b=this.screenBox()!;return this.app.view.toWorld((b.minX+b.maxX)/2,(b.minY+b.maxY)/2);
  }
  private handles():Handle[]{
    const b=this.screenBox();if(!b)return [];
    const out:Handle[]=[
      {name:'resize',point:{x:b.minX,y:b.minY},corner:0},{name:'resize',point:{x:b.maxX,y:b.minY},corner:1},
      {name:'resize',point:{x:b.maxX,y:b.maxY},corner:2},{name:'resize',point:{x:b.minX,y:b.maxY},corner:3},
      {name:'rotate',point:{x:(b.minX+b.maxX)/2,y:b.minY-25}}];
    if(this.objects.length===1&&this.selected?.kind==='stroke'&&this.selected.shape){
      const o=this.selected,s=o.shape!;
      const addPoint=(name:Mode,p:Pt)=>{
        const handle:Handle={name,point:this.app.view.toScreen(o.ox+p.x,o.oy+p.y)};
        out.unshift(handle);return handle;
      };
      const add=(name:Mode,x:number,y:number)=>addPoint(name,matApply(s.frame,x,y));
      const ends:Pt[]=[];
      const addEnd=(name:Mode,head:Float32Array|undefined,pts:Float32Array,atStart=false)=>{
        const i=atStart?0:pts.length-3,tip={x:pts[i],y:pts[i+1]};
        const base=head?{x:(head[0]+head[6])/2,y:(head[1]+head[7])/2}:tip;
        const handle=addPoint(name,base);ends.push(handle.point);
        if(head&&(name==='startpoint'||name==='endpoint')){
          handle.tip=this.app.view.toScreen(o.ox+tip.x,o.oy+tip.y);
          ends.push(handle.tip);
        }
      };
      if(s.kind==='line'||s.kind==='arrow'){
        const [first,second]=s.kind==='arrow'?arrowHeads(o):[];
        const startOnly=s.headAtStart&&!s.both;
        addEnd('startpoint',startOnly?first:second,o.pts,true);
        addEnd('endpoint',startOnly?undefined:first,o.pts);
      }
      if(s.kind==='coordinates'){
        const [x,y]=coordinateAxes(o);
        addEnd('axisX',arrowHeads(x)[0],x.pts);
        addEnd('axisY',arrowHeads(y)[0],y.pts);
        for(const axis of ['x','y'] as const){
          const {length,sign,grip}=negativeAxisGrip(s,axis,this.app.view.scale);
          const point=(d:number)=>matApply(s.frame,axis==='x'?sign*d:0,axis==='y'?sign*d:0);
          const h=addPoint(axis==='x'?'axisNegX':'axisNegY',point(grip));
          if(grip>length){
            const p=point(length);
            h.anchor=this.app.view.toScreen(o.ox+p.x,o.oy+p.y);
          }
          ends.push(h.point);
        }
      }
      if(s.pv){
        // При проходе через конец дуги жёлтая ручка рисуется поверх него.
        const d=s.pv.diagonal, scale=add('pvScale',d,d);
        addEnd('startpoint',undefined,o.pts,true);
        addEnd('endpoint',undefined,o.pts);
        // Разводим совпавшие ручки в покое. При движении сохраняем вынос,
        // который был в момент захвата, чтобы квадрат не прыгал возле концов.
        let offset=this.mode==='pvScale'?this.pvScaleOffset:undefined;
        if(this.mode!=='pvScale'&&ends.some(p=>Math.hypot(p.x-scale.point.x,p.y-scale.point.y)<14)){
          const zero=this.app.view.toScreen(o.ox+s.frame.e,o.oy+s.frame.f);
          const dx=scale.point.x-zero.x,dy=scale.point.y-zero.y,k=20/Math.hypot(dx,dy);
          offset={x:dx*k,y:dy*k};
        }
        if(offset){
          scale.anchor=scale.point;
          scale.point={x:scale.point.x+offset.x,y:scale.point.y+offset.y};
        }
        ends.push(scale.point);
      }
      s.controls?.forEach((p,i)=>add(i===0?'control1':'control2',p.x,p.y));
      if(s.kind==='sine'){
        add('amplitude',s.period/4,-s.amplitude);add('period',s.period,0);add('length',s.period*s.cycles,0);
        // У одного периода ручки длины и периода совпадали. Разносим их на экране.
        out[0].point.y+=18;
      }
      if(s.kind==='parabola')add('bend',s.length/2,s.height/2+s.bend);
      // Концы тонкой линии и вершины стрелок часто совпадают с углами рамки.
      for(const h of out){
        if(h.corner===undefined||!ends.some(p=>Math.abs(p.x-h.point.x)<9&&Math.abs(p.y-h.point.y)<9))continue;
        h.anchor=h.point;
        h.point={x:h.point.x+(h.corner===0||h.corner===3?-18:18),y:h.point.y+(h.corner<2?-18:18)};
      }
    }
    if(smallSelection(b)){
      // У совсем мелких объектов даже углы рамки могут перехватить касание середины.
      const dx=Math.max(0,13-(b.maxX-b.minX)/2),dy=Math.max(0,13-(b.maxY-b.minY)/2);
      if(dx||dy)for(const h of out){
        if(h.corner===undefined||h.anchor)continue;
        h.anchor=h.point;
        h.point={x:h.point.x+(h.corner===0||h.corner===3?-dx:dx),y:h.point.y+(h.corner<2?-dy:dy)};
      }
      if(!this.showSmallPivot)return out;
    }
    const anchor=this.app.view.toScreen(this.center().x,this.center().y);
    let point=anchor;
    // Центр, поставленный на угол, не закрывает ручку размера. Крестик выносится наружу,
    // короткая соединительная линия указывает точное положение оси вращения.
    if(this.mode!=='pivot'&&out.some(h=>Math.hypot(h.point.x-anchor.x,h.point.y-anchor.y)<14)){
      point={x:anchor.x+(anchor.x<=(b.minX+b.maxX)/2?-16:16),y:anchor.y+(anchor.y<=(b.minY+b.maxY)/2?-16:16)};
    }
    out.push({name:'pivot',point,anchor});return out;
  }
  begin(s:PenSample,fromDrawing=false):void {
    this.finishNudge();
    const forceBox=this.app.input.held('gesture.selectionBox',s);
    const additive=!fromDrawing&&this.app.input.held('gesture.addSelection',s);
    this.removeOnClick=undefined;
    this.moveStarted=false;this.imageSnap=null;this.moveAnchor=undefined;this.lastResize=null;
    this.initialManualPivot=this.pivot!==null;
    this.start=this.last={x:s.x,y:s.y};this.group={};this.modifySelection=additive||forceBox;this.originals=this.objects;this.box=this.screenBox();this.initialPivot=this.objects.length?this.center():null;
    if(forceBox||(this.dragMode==='box'&&!additive)){this.beginBox();return;}
    const distance=(p:Pt)=>Math.hypot(p.x-s.x,p.y-s.y);
    const centerResize=this.app.input.held('gesture.resizeCenter',s);
    const additiveResize=additive&&this.app.input.held('gesture.resizeFree',s);
    let handle:Handle|undefined,nearest=Infinity;
    for(const h of this.handles()){
      if(additive&&!(additiveResize&&h.name==='resize'))continue;
      const alternate=h.tip??(centerResize&&h.name==='resize'?h.anchor:undefined);
      const d=alternate?Math.min(distance(h.point),distance(alternate)):distance(h.point);
      if(d<nearest&&d<(h.name==='pivot'?5:9)){handle=h;nearest=d;}
    }
    if(handle){
      this.mode=handle.name;this.corner=handle.corner??0;
      // Короткое касание ручки вращения меняет только видимость крестика.
      const waitForRotation=this.mode==='rotate'&&this.box&&smallSelection(this.box);
      this.moveStarted=!waitForRotation&&!(handle.anchor&&(this.mode==='axisNegX'||this.mode==='axisNegY'));
      if(this.mode==='pvScale'){
        const {anchor,point}=handle;
        this.pvScaleOffset=anchor&&{x:point.x-anchor.x,y:point.y-anchor.y};
        this.app.renderer.invalidateLive();
      }
      if(handle.name==='resize')this.imageSnap=ImageSnap.forSelection(this.originals);
      if(handle.name!=='pivot'&&this.editingShape())this.app.renderer.busy=true;
      if(handle.name==='pivot'){
        this.pivotOffset={x:s.x-handle.anchor!.x,y:s.y-handle.anchor!.y};this.pivotSnap=null;this.pivotSnapped=false;
      }
      return;
    }
    // Существующие ручки имеют приоритет: Ctrl у угла растягивает от центра,
    // а в остальном месте добавляет/двигает точку Безье.
    if(!additive&&this.app.input.held('gesture.bezier',s)&&this.objects.length===1&&bendable(this.selected)){
      this.app.renderer.busy=true;
      this.mode='curve';this.curveIndex=nextControlIndex(this.app,this.selected,s);this.move([s]);return;
    }
    const b=this.box;
    const insideSelection=b&&s.x>=b.minX&&s.x<=b.maxX&&s.y>=b.minY&&s.y<=b.maxY;
    if(!additive&&insideSelection){this.mode='move';return;}
    const p=this.app.view.toWorld(s.x,s.y),pad=PICK_RADIUS/this.app.view.scale;
    const candidates=this.app.doc.query({minX:p.x-pad,minY:p.y-pad,maxX:p.x+pad,maxY:p.y+pad});
    const found=this.picker.nearest(candidates,p,this.app.view.scale);
    if(found){
      const unit=selectionUnit(found);
      if(additive&&this.objects.some(o=>selectionUnit(o)===unit)){
        // Щелчок снимает объект при отрыве. Движение переносит выделение целиком.
        this.removeOnClick=unit;
      }else{
        const members=includeGroupMembers([found],this.app.doc.values());
        this.set(additive?[...this.objects,...members]:members);
        this.originals=this.objects;this.box=this.screenBox();
        this.initialManualPivot=false;this.initialPivot=this.center();
      }
      this.mode='move';
      // В X без модификаторов можно сразу взять конец ещё не выбранной линии.
      if(!fromDrawing&&!additive&&this.objects.length===1&&bendable(found)&&!this.app.input.held('gesture.bezier',s)){
        const start=this.app.view.toScreen(found.ox+found.pts[0],found.oy+found.pts[1]);
        const i=found.pts.length-3,end=this.app.view.toScreen(found.ox+found.pts[i],found.oy+found.pts[i+1]);
        const ds=distance(start),de=distance(end);
        if(Math.min(ds,de)<9)this.mode=ds<de?'startpoint':'endpoint';
      }
    }else if(insideSelection){
      this.mode='move';
    }else this.beginBox();
  }
  private beginBox():void {
    this.mode='box';
    if(this.modifySelection)this.app.renderer.setLive(this.draw);
    else this.set([]);
  }
  secondary(s:PenSample):void {
    if(this.mode!=='none'||this.objects.length!==1||!bendable(this.selected))return;
    const next=withoutControlAt(this.app,this.selected,s);if(next)this.replace([next]);
  }
  move(samples:PenSample[]):void {
    const s=samples.at(-1);if(!s)return;this.last={x:s.x,y:s.y};
    if(this.mode==='box'){this.app.renderer.invalidateLive();return;}
    if(this.mode==='none'||!this.originals.length)return;
    if(!this.moveStarted&&(this.mode==='move'||this.mode==='startpoint'||this.mode==='endpoint'||this.mode==='rotate')){
      if(this.mode==='move'){
        if(!samples.some(p=>p.x!==this.start.x||p.y!==this.start.y))return;
        this.imageSnap=ImageSnap.forSelection(this.originals);
      }else if(Math.hypot(s.x-this.start.x,s.y-this.start.y)<HANDLE_DRAG_THRESHOLD)return;
      this.moveStarted=true;if(this.editingShape())this.app.renderer.busy=true;
    }
    const view=this.app.view,p=view.toWorld(s.x,s.y),a=view.toWorld(this.start.x,this.start.y);
    if(this.mode==='pivot'){
      const target=this.snapPivot({x:s.x-this.pivotOffset.x,y:s.y-this.pivotOffset.y},this.app.input.held('gesture.pivotFree',s));
      this.pivot=view.toWorld(target.x,target.y);this.app.renderer.invalidateLive();return;
    }
    let m=identity(),unchanged=s.x===this.start.x&&s.y===this.start.y;
    const gridModifier=this.app.input.held('gesture.grid',s);
    const snap=!unchanged&&!gridModifier;
    const {snapToGrid,snapToImages,grid}=this.app.settings;
    const gridStep=snap&&snapToGrid?grid.step:null;
    if(this.mode==='move'){
      m.e=p.x-a.x;m.f=p.y-a.y;
      if(this.imageSnap){
        const offset=this.imageSnap.move(this.app.doc,{x:m.e,y:m.f},view.scale,gridStep,snap&&snapToImages);
        m.e=offset.x;m.f=offset.y;
        this.app.renderer.invalidateLive();
      }else if(!unchanged&&(gridStep||gridModifier)){
        if(!this.moveAnchor){
          const point=selectionMoveAnchor(this.originals,a);
          const cells=this.originals.every(o=>o.kind==='stroke'&&o.shape&&usesCellTargets(o.shape.kind));
          this.moveAnchor={point:point??selectionMoveAnchor(this.originals,a,true),external:!point,cells};
        }
        const anchor=this.moveAnchor.point;
        if(anchor&&(this.moveAnchor.external?gridModifier:!!gridStep)){
          const raw={x:anchor.x+m.e,y:anchor.y+m.f};
          const point=(this.moveAnchor.cells?cellTarget(raw,this.app.settings):undefined)??snapPoint(raw,grid.step);
          m.e=point.x-anchor.x;m.f=point.y-anchor.y;
        }
      }
      unchanged ||= m.e===0&&m.f===0;
      // Много отсчётов пера могут указывать на один узел. Геометрия уже на месте.
      const original=this.originals[0];
      if(!unchanged&&this.selected?.ox===original.ox+m.e&&this.selected.oy===original.oy+m.f)return;
    }
    else if(this.mode==='rotate'){
      const c=this.initialPivot!;let angle=Math.atan2(p.y-c.y,p.x-c.x)-Math.atan2(a.y-c.y,a.x-c.x);
      if(this.app.input.held('gesture.rotate',s))angle=Math.round(angle/(Math.PI/12))*Math.PI/12;m=rotation(c,angle);
    }else if(this.mode==='resize'){
      m=this.resizeMatrix(s,gridStep,snap&&snapToImages);
      unchanged ||= sameTransform(m,identity(),view.scale);
      if(this.imageSnap){
        this.app.renderer.invalidateLive();
        if(!unchanged&&this.lastResize&&sameTransform(m,this.lastResize,view.scale))return;
        this.lastResize=unchanged?null:m;
      }
    }else{
      const o=this.originals[0];if(o.kind!=='stroke'||!o.shape)return;
      const shape={...o.shape},inverse=matInvert(shape.frame),local=matApply(inverse,p.x-o.ox,p.y-o.oy);
      if(this.mode==='amplitude'||this.mode==='period'){
        const frame=shape.frame;
        // Смещение от места захвата, в системе фигуры. Перо может попасть на край квадратика.
        const dx=p.x-a.x,dy=p.y-a.y;
        const delta=this.mode==='amplitude'?inverse.b*dx+inverse.d*dy:inverse.a*dx+inverse.c*dy;
        if(!Number.isFinite(delta))return;
        const useGrid=gridSnap(snapToGrid,gridModifier);
        if(this.mode==='amplitude'){
          const y=delta-shape.amplitude;
          shape.amplitude=useGrid?snapSineAmplitude(Math.abs(y),frame,grid.step):Math.abs(y);
          if(y>0&&shape.amplitude>0)shape.frame={...frame,c:-frame.c,d:-frame.d};
        }else{
          const period=Math.abs(shape.period+delta);
          shape.period=snapSinePeriod(period,{...frame,e:o.ox+frame.e,f:o.oy+frame.f},useGrid?grid.step:null);
        }
        if(unchanged||Math.abs(delta)<1e-9||(shape.frame===frame&&shape.amplitude===o.shape.amplitude&&shape.period===o.shape.period)){
          this.applyStrokeDrag();return;
        }
      }
      if(this.mode==='length'||this.mode==='bend'){
        const dx=p.x-a.x,dy=p.y-a.y;
        if(this.mode==='length')shape.cycles=Math.min(1000,Math.max(0,shape.cycles+(inverse.a*dx+inverse.c*dy)/shape.period));
        else shape.bend+=inverse.b*dx+inverse.d*dy;
        if(shape.cycles===o.shape.cycles&&shape.bend===o.shape.bend){this.applyStrokeDrag();return;}
      }
      if(this.mode==='axisX'||this.mode==='axisY'||this.mode==='axisNegX'||this.mode==='axisNegY'){
        // Сохраняем точку захвата, меняем только одну длину вдоль собственной оси.
        const before=matApply(inverse,a.x-o.ox,a.y-o.oy);
        if(this.mode==='axisX')shape.length+=local.x-before.x;
        else if(this.mode==='axisY')shape.height+=local.y-before.y;
        else{
          const axis=this.mode==='axisNegX'?'x':'y';
          const {length,sign,grip,scale}=negativeAxisGrip(shape,axis,view.scale);
          const delta=sign*(local[axis]-before[axis]);
          // Не создаём полуось от дрожания пера. После захвата можно вернуться
          // ближе к нулю, чем исходное положение вынесенной ручки.
          if(!this.moveStarted){
            if((length?Math.abs(delta):delta)*scale*view.scale<HANDLE_DRAG_THRESHOLD)return;
            this.moveStarted=true;
          }
          let next=Math.max(0,(!length||delta>0?grip:length)+delta);
          if(gridSnap(snapToGrid,gridModifier))next=Math.round(next*scale/grid.step)*grid.step/scale;
          if(next<1e-9)next=0;
          if((length&&(unchanged||Math.abs(delta)<1e-9))||Math.abs(next-length)<1e-9){
            this.applyStrokeDrag();return;
          }
          const negative={x:0,y:0,...shape.negativeAxes,[axis]:next};
          if(negative.x||negative.y)shape.negativeAxes=negative;
          else delete shape.negativeAxes;
        }
      }
      if(this.mode==='curve'){
        const controls=[...(shape.controls??[])];controls[this.curveIndex]=local;shape.controls=controls;
      }
      if(this.mode==='control1'||this.mode==='control2'){
        const index=this.mode==='control1'?0:1,controls=[...shape.controls!],old=matApply(shape.frame,controls[index].x,controls[index].y);
        controls[index]=matApply(matInvert(shape.frame),old.x+p.x-a.x,old.y+p.y-a.y);shape.controls=controls;
      }
      if(shape.pv){
        if(unchanged){this.applyStrokeDrag();return;}
        const arc=shape.pv;
        const frame={...shape.frame,e:o.ox+shape.frame.e,f:o.oy+shape.frame.f};
        if(this.mode==='pvScale'){
          const next=dragPvScale(shape.frame,arc.diagonal,{x:p.x-a.x,y:p.y-a.y});
          const screen=matMul(view.matrix(),{...next.frame,e:frame.e,f:frame.f});
          const fitted=fitPvArc(arc,next.diagonal,shape.gamma??1,screen,view.width,view.height,grid.step*view.scale*view.dpr,view.dpr);
          if(!fitted)return; // За видимыми границами оставляем последнее доступное положение.
          shape.frame=next.frame;
          shape.pv=fitted;
        }else{
          const key=this.mode==='startpoint'?'start':'end', gamma=shape.gamma??1;
          const old=pvPoint(arc.diagonal,gamma,arc[key]);
          const delta=matApply(inverse,p.x-a.x+shape.frame.e,p.y-a.y+shape.frame.f);
          const target={x:old.x+delta.x,y:old.y+delta.y};
          const {ratio}=pvEnd(this.app,frame,arc,gamma,target,gridModifier);
          shape.pv={...arc,[key]:ratio};
        }
        if(shape.frame===o.shape.frame&&Math.abs(shape.pv.diagonal-arc.diagonal)<1e-9&&
           Math.abs(shape.pv.start/arc.start-1)+Math.abs(shape.pv.end/arc.end-1)<1e-9){
          this.applyStrokeDrag();return;
        }
      }else if(this.mode==='endpoint'||this.mode==='startpoint'){
        const fromStart=this.mode==='startpoint';
        const frame={...shape.frame,e:o.ox+shape.frame.e,f:o.oy+shape.frame.f};
        const start={x:frame.e,y:frame.f},end=matApply(frame,shape.length,shape.height);
        const fixed=fromStart?end:start, moving=fromStart?start:end;
        // Привязываем вершину в координатах холста, сохраняя смещение пера от неё при захвате за основание.
        const raw={x:moving.x+(p.x-a.x),y:moving.y+(p.y-a.y)};
        const angle=this.app.input.held('gesture.angle',s);
        const guide=gridStep!==null&&!angle?lineTarget(this.app.doc,raw,this.app.settings,view.scale):undefined;
        const target=guide??snapSegment(fixed,raw,grid.step,gridStep!==null,angle).end;
        if(unchanged||Math.hypot(target.x-moving.x,target.y-moving.y)*view.scale<1e-7){
          this.applyStrokeDrag();
          this.pivot=this.initialManualPivot?this.initialPivot:null;
          return;
        }
        const x=target.x-o.ox,y=target.y-o.oy,tip=matApply(matInvert(shape.frame),x,y);
        if(fromStart){
          // Перенос начала локальной системы сохраняет дальний конец и обе ручки Безье на холсте.
          shape.frame={...shape.frame,e:x,f:y};shape.length-=tip.x;shape.height-=tip.y;
          if(shape.controls)shape.controls=shape.controls.map(c=>({x:c.x-tip.x,y:c.y-tip.y}));
        }else{shape.length=tip.x;shape.height=tip.y;}
      }
      const current=this.selected?.kind==='stroke'?this.selected.shape:undefined;
      if(current&&(['amplitude','period','cycles','bend','length','height'] as const).every(key=>shape[key]===current[key])&&
         shape.negativeAxes?.x===current.negativeAxes?.x&&shape.negativeAxes?.y===current.negativeAxes?.y&&
         JSON.stringify(shape.frame)===JSON.stringify(current.frame)&&JSON.stringify(shape.controls)===JSON.stringify(current.controls)&&JSON.stringify(shape.pv)===JSON.stringify(current.pv))return;
      this.applyStrokeDrag(rebuildShape(o,shape));return;
    }
    if(this.originals.length>1||this.originals[0].kind!=='stroke'){
      this.previewTransform(unchanged?identity():m);return;
    }
    if(unchanged){
      this.applyStrokeDrag();
      this.pivot=this.initialManualPivot?this.initialPivot:null;return;
    }
    this.pivot=this.initialManualPivot&&this.initialPivot?matApply(m,this.initialPivot.x,this.initialPivot.y):null;
    this.applyStrokeDrag(this.transformed(m)[0]);
  }
  /** Геометрия отсчитывается от захвата, цвет берём у текущего штриха даже при возврате ручки. */
  private applyStrokeDrag(geometry=this.originals[0]):void {
    const current=this.selected;
    if(geometry.kind!=='stroke'||current?.kind!=='stroke')return;
    const next=withStrokeColor(geometry,current.color);
    if(next===this.originals[0])this.app.history.cancelGroup(this.group);
    else this.replace([next],this.group);
  }
  private transformed(m:Mat,objects:readonly Obj[]=this.originals):Obj[] {
    return objects.map(o=>{const n=transformObject(o,m,this.app.settings.selection.keepWidth);inheritImage(o,n);return n;});
  }
  private previewTransform(matrix:Mat):void {
    const {view,renderer}=this.app;
    const reset=sameTransform(matrix,identity(),view.scale);
    if(this.transformPreview?sameTransform(matrix,this.transformPreview.matrix,view.scale):reset)return;
    this.transformPreview??=new TransformPreview(this.app.doc,view,this.originals,matrix,this.mode==='resize'&&!this.bulk,
      this.mode==='resize'&&this.bulk?this.app.settings.selection.keepWidth:undefined);
    this.transformPreview.matrix=matrix;
    renderer.setTransformPreview(this.transformPreview);
    if(this.bulk){
      this.pivot=this.initialManualPivot&&this.initialPivot?matApply(matrix,this.initialPivot.x,this.initialPivot.y):null;
    }else if(this.mode==='rotate')this.rotated=reset?this.originals:this.transformed(matrix);
    else{
      this.pivot=this.initialManualPivot&&this.initialPivot?matApply(matrix,this.initialPivot.x,this.initialPivot.y):null;
      this.applyingPose=true;
      try{
        if(reset){this.app.history.cancelGroup(this.group);this.set(this.originals,false);}
        else this.replace(this.transformed(matrix),this.group);
      }finally{this.applyingPose=false;}
    }
    renderer.invalidateLive();
  }
  private resizeMatrix(s:PenSample,gridStep:number|null,alignImages:boolean):Mat {
    const b=this.box!,left=this.corner===0||this.corner===3,top=this.corner<2;
    const centerResize=this.app.input.held('gesture.resizeCenter',s);
    const cx=centerResize?(b.minX+b.maxX)/2:left?b.maxX:b.minX,cy=centerResize?(b.minY+b.maxY)/2:top?b.maxY:b.minY;
    const bx=left?b.minX:b.maxX,by=top?b.minY:b.maxY;
    let sx=1+(s.x-this.start.x)/(bx-cx||1),sy=1+(s.y-this.start.y)/(by-cy||1);
    // Размер ведёт экранная X. При переходе через противоположную сторону сохраняем отражение.
    const independent=this.app.input.held('gesture.resizeFree',s);
    if(!independent)sy=Math.sign(sy||1)*Math.abs(sx);
    sx=Math.abs(sx)<.0001?(sx<0?-.0001:.0001):sx;sy=Math.abs(sy)<.0001?(sy<0?-.0001:.0001):sy;
    if(sx===1&&sy===1){this.imageSnap?.clear();return identity();}
    const view=this.app.view,v={...view.matrix()};
    for(const k of ['a','b','c','d','e','f'] as const)v[k]/=view.dpr;
    const raw=matMul(matInvert(v),matMul(around({x:cx,y:cy},{a:sx,b:0,c:0,d:sy,e:0,f:0}),v));
    if(!this.imageSnap)return raw;
    if(!gridStep&&!alignImages){this.imageSnap.clear();return raw;}
    const bounds=this.originals.map(o=>transformObject(o,raw,true).bbox).reduce(bboxUnion);
    const pivot=view.toWorld(cx,cy),corner=view.toWorld(cx+(bx-cx)*sx,cy+(by-cy)*sy);
    const correction=this.imageSnap.resize(this.app.doc,bounds,pivot,corner,independent,view.scale,gridStep,alignImages);
    return matMul(correction,raw);
  }
  modifiersChanged():void{if(this.mode!=='none')this.move([{...this.last,pressure:.5,t:performance.now(),ctrl:this.app.input.ctrl,shift:this.app.input.shift,alt:this.app.input.alt,meta:this.app.input.meta}]);}
  private editingShape():boolean {
    return this.objects.length===1&&this.selected?.kind==='stroke'&&!!this.selected.shape&&!this.selected.marker;
  }
  private snapPivot(p:Pt,free:boolean):Pt {
    this.pivotSnapped=false;
    if(free||!this.box){this.pivotSnap=null;return p;}
    // Порог в экранных пикселях одинаков при любом масштабе. Выход из точки чуть шире входа.
    if(this.pivotSnap&&Math.hypot(p.x-this.pivotSnap.x,p.y-this.pivotSnap.y)<=14){this.pivotSnapped=true;return this.pivotSnap;}
    this.pivotSnap=null;
    const b=this.box,xs=[b.minX,(b.minX+b.maxX)/2,b.maxX],ys=[b.minY,(b.minY+b.maxY)/2,b.maxY];
    const anchors=xs.flatMap(x=>ys.map(y=>({x,y}))).sort((a,b)=>Math.hypot(p.x-a.x,p.y-a.y)-Math.hypot(p.x-b.x,p.y-b.y));
    if(Math.hypot(p.x-anchors[0].x,p.y-anchors[0].y)<=10){this.pivotSnapped=true;return this.pivotSnap=anchors[0];}
    const q={...p};
    if(p.y>=b.minY&&p.y<=b.maxY)for(const x of [b.minX,b.maxX])if(Math.abs(p.x-x)<=8){q.x=x;this.pivotSnapped=true;break;}
    if(p.x>=b.minX&&p.x<=b.maxX)for(const y of [b.minY,b.maxY])if(Math.abs(p.y-y)<=8){q.y=y;this.pivotSnapped=true;break;}
    return q;
  }
  end():void {
    if(this.mode==='move'&&!this.moveStarted&&this.removeOnClick!==undefined){
      this.set(this.objects.filter(o=>selectionUnit(o)!==this.removeOnClick));
    }
    if(this.mode==='rotate'&&!this.moveStarted)this.showSmallPivot=!this.showSmallPivot;
    if(this.transformPreview){
      const matrix=this.transformPreview.matrix;
      const next=this.bulk&&!sameTransform(matrix,identity(),this.app.view.scale)?this.transformed(matrix):this.rotated;
      this.rotated=null;this.transformPreview=null;
      if(next)this.replace(next,this.group);
      this.app.renderer.finishTransformPreview();
    }
    if(this.mode==='box'){
      const b={minX:Math.min(this.start.x,this.last.x),minY:Math.min(this.start.y,this.last.y),maxX:Math.max(this.start.x,this.last.x),maxY:Math.max(this.start.y,this.last.y)};
      const {view}=this.app, matrix=view.matrix(), d=view.dpr;
      const found=enclosedObjects(this.app.doc.values(),o=>{
        const r=matBBox(matrix,o.bbox);
        return r.minX/d>=b.minX&&r.maxX/d<=b.maxX&&r.minY/d>=b.minY&&r.maxY/d<=b.maxY;
      });
      let next=found;
      if(this.modifySelection){
        const enclosed=new Set(found.map(o=>o.id));
        const remaining=this.originals.filter(o=>!enclosed.has(o.id));
        next=remaining.length<this.originals.length?remaining:[...this.originals,...found];
      }
      this.mode='none';this.set(next);
    }
    this.app.history.endGroup(this.group);this.mode='none';this.originals=[];this.imageSnap=null;this.pivotSnapped=false;this.pivotSnap=null;this.app.renderer.busy=false;this.app.renderer.invalidateLive();
  }
  cancel():void{
    const preview=this.transformPreview;
    if(preview){preview.matrix=identity();this.transformPreview=null;this.rotated=null;}
    this.app.history.cancelGroup(this.group);
    if(preview)this.app.renderer.finishTransformPreview();
    this.mode='none';this.originals=[];this.imageSnap=null;this.app.renderer.busy=false;this.set([]);
  }
  private replace(next:readonly Obj[],group?:object):void {
    if(this.keyMove&&this.keyMove.group!==group)this.finishNudge();
    let added=next,removed=this.objects;
    if(next.length===removed.length&&next.some((o,i)=>o===removed[i])){
      // Тяжёлые растры и пропущенные фрагменты не расходуют бюджет отмены смены цвета.
      const changed:Obj[]=[],previous:Obj[]=[];
      next.forEach((o,i)=>{if(o!==this.objects[i]){changed.push(o);previous.push(this.objects[i]);}});
      added=changed;removed=previous;
    }
    if(!added.length&&!removed.length)return;
    this.replacing='selection';
    try{this.app.history.commit({added,removed},group);}finally{this.replacing=null;}
    this.set(next,false);
  }
  remove():void {if(this.objects.length&&!this.app.input.drawing){this.finishNudge();this.app.history.commit({added:[],removed:this.objects});this.set([]);}}
  groupSelection():void {
    if(this.app.input.drawing||this.app.input.blocked||new Set(this.objects.map(selectionUnit)).size<2)return;
    this.finishNudge();
    const id=crypto.randomUUID();
    this.replace(this.objects.map(o=>{
      const next={...o,groups:[id,...(o.groups??[])]};
      inheritImage(o,next);return next;
    }));
  }

  ungroupSelection():void {
    if(this.app.input.drawing||this.app.input.blocked||!this.objects.length)return;
    this.finishNudge();
    const doc=this.app.doc,parts=new Map<number,Obj[]>();
    for(const o of this.objects){
      if(o.groups?.length){
        const next=withoutOuterGroup(o);
        inheritImage(o,next);parts.set(o.id,[next]);
      }else if(o.kind==='svg'){
        const letters=splitSvgText(o,()=>doc.nextId());
        if(letters)parts.set(o.id,letters);
      }
    }
    if(!parts.size)return;
    if([...parts.values()].every(row=>row.length===1)){
      this.replace(this.objects.map(o=>parts.get(o.id)?.[0]??o));return;
    }
    // Буквы занимают место слова, в том числе под перекрывающими его соседями.
    const selected=new Set(this.objects.map(o=>o.id)),selection:Obj[]=[],added:Obj[]=[],removed:Obj[]=[];
    let nextLayer=0;
    for(const o of [...doc.values()].sort((a,b)=>a.z-b.z)){
      const row=parts.get(o.id)??[o],z=Math.max(o.z,nextLayer);
      if(row[0]!==o||z!==o.z)removed.push(o);
      row.forEach((part,i)=>{
        const next=part.z===z+i?part:{...part,z:z+i};
        if(next!==part)inheritImage(part,next);
        if(next!==o)added.push(next);
        if(selected.has(o.id))selection.push(next);
      });
      if(row.length>1||z!==o.z)nextLayer=z+row.length;
    }
    this.replacing='selection';
    try{this.app.history.commit({added,removed});}finally{this.replacing=null;}
    this.set(selection);
  }
  /** Стрелки сдвигают всю группу в экранном направлении, независимо от масштаба/поворота. */
  nudge(dx:number,dy:number,key?:KeyLike):void {
    if(!this.objects.length||this.app.input.drawing||this.app.input.blocked)return;
    if(!key?.repeat||this.keyMove?.code!==key.code)this.finishNudge();
    const {view,doc,renderer}=this.app;
    const a=view.toWorld(0,0),b=view.toWorld(dx,dy),x=b.x-a.x,y=b.y-a.y;
    if(this.pivot)this.pivot={x:this.pivot.x+x,y:this.pivot.y+y};
    if(key&&!this.keyMove){
      this.keyMove={code:key.code,group:{}};
      // Пока пишется буфер, вырезание проверяет версии объектов непосредственно в документе.
      if(this.objects.length>=BULK_TRANSFORM_COUNT&&!this.app.clipboard.busy)
        this.keyMove.preview=TransformPreview.forNudge(doc,view,this.objects,identity());
    }
    const preview=this.keyMove?.preview;
    if(preview){
      // Повтор клавиши двигает снимок без перестроения пространственного индекса.
      const m=preview.matrix;
      preview.matrix={...m,e:m.e+x,f:m.f+y};
      renderer.setTransformPreview(preview);renderer.invalidateLive();
    }else this.replace(this.transformed({...identity(),e:x,f:y},this.objects),this.keyMove?.group);
  }
  finishPending():void {this.finishNudge();}
  finishNudge(code?:string):void {
    const move=this.keyMove;
    if(!move)return;
    // У буквенных назначений macOS может не доставить keyup до отпускания Cmd.
    if(code!==undefined&&code!==move.code&&!(code.startsWith('Meta')&&move.code.startsWith('Key')))return;
    this.keyMove=null;
    if(move.preview){
      this.replace(this.transformed(move.preview.matrix,this.objects));
      // Клавишу успели отпустить до кадра. Сразу показываем итоговые плитки,
      // иначе пришлось бы заново рисовать и старое положение для снимка.
      if(move.preview.prepared)this.app.renderer.finishTransformPreview();
      else this.app.renderer.setTransformPreview(null);
    }else this.app.history.endGroup(move.group);
  }
  reorder(direction:ObjectOrder):void {
    if(!this.objects.length||this.app.input.drawing||this.app.input.blocked)return;
    this.finishNudge();
    const edit=reorderObjects(this.app.doc.values(),new Set(this.objects.map(o=>o.id)),direction);
    if(!edit.added.length)return;
    const previous=new Map(edit.removed.map(o=>[o.id,o]));
    for(const o of edit.added)inheritImage(previous.get(o.id)!,o);
    // Правка затрагивает также соседей, но состав выделения и центр вращения сохраняются.
    this.replacing='order';
    try{this.app.history.commit(edit);}finally{this.replacing=null;}
  }
  rotate(degrees:number):void {
    if(!this.objects.length||this.app.input.drawing)return;
    this.finishNudge();
    const m=rotation(this.center(),degrees*Math.PI/180);this.replace(this.objects.map(o=>{const n=transformObject(o,m,true);inheritImage(o,n);return n;}));
  }
  recolor(color:string):void {
    this.finishNudge();
    const dragging=this.originals.length===1&&this.originals[0].kind==='stroke'&&
      !['none','box','pivot'].includes(this.mode);
    this.replace(this.objects.map(o=>{
      if(o.kind==='stroke')return withStrokeColor(o,color);
      if(o.kind==='svg')return recolorSvg(o,color);
      if(o.kind!=='vector')return o;
      const fill=recoloredPaint(o.fill,color),stroke=recoloredPaint(o.stroke,color);
      if(fill===o.fill&&stroke===o.stroke)return o;
      const next={...o,fill,stroke};inheritImage(o,next);return next;
    }),dragging?this.group:undefined);
  }
  width(factor:number):void {
    this.finishNudge();
    this.replace(this.objects.map(o=>{
      if(o.kind!=='stroke')return o;
      const min=o.shape||o.marker?WIDTH_MIN:PEN_MIN,pts=o.pts.slice();
      let changed=false;
      for(let i=2;i<pts.length;i+=3){
        // Тонкие связки пера и масштабированные штрихи могут уже выходить за пределы шкалы.
        const w=pts[i];
        pts[i]=factor<1?Math.min(w,Math.max(min,w*factor)):Math.max(w,Math.min(240,w*factor));
        if(pts[i]!==w)changed=true;
      }
      if(!changed)return o;
      const n={...o,...makeStroke(o.id,o.z,o.ox,o.oy,pts,o.color),...(o.dash?{dash:scaleDash(o.dash,factor)}:{})};return o.shape?rebuildShape(n):withShapeBounds(n);
    }));
  }
  editShapes(edit:(o:StrokeObj)=>StrokeObj,group?:object):void {
    this.finishNudge();
    this.replace(this.objects.map(o=>o.kind==='stroke'?edit(o):o),group);
  }
  markerOpacity(opacity:number,group?:object):void {
    this.finishNudge();
    this.replace(this.objects.map(o=>isMarker(o)&&o.opacity!==opacity?{...o,opacity}:o),group);
  }
  /** В M команды инструментов меняют одну выбранную фигуру, сохраняя порядок концов. */
  setLineHeads(mode:'line'|'next'|'previous'|'reverse'):boolean {
    const o=this.selected;
    if(this.objects.length!==1||!bendable(o))return false;
    const shape=o.shape!;
    if(this.app.input.blocked||this.app.input.drawing)return true;
    const states=['line','end','start','both'] as const;
    const current=shape.kind==='line'?'line':shape.both?'both':shape.headAtStart?'start':'end';
    let state:typeof states[number];
    if(mode==='line')state='line';
    else if(mode==='reverse')state=current==='both'?'both':current==='start'?'end':'start';
    else state=states[(states.indexOf(current)+(mode==='next'?1:states.length-1))%states.length];
    if(state===current)return true;

    const both=state==='both';
    const next:typeof shape=state==='line'?{...shape,kind:'line'}:withArrowHeadCount(shape,both,this.app.arrowHeadSettings('arrow',both),this.app.settings.grid.step);
    if(state==='start')next.headAtStart=true;
    else delete next.headAtStart;
    if(mode==='line'){
      next.both=false;
      delete next.headGridStep;
      delete next.savedHeadStyle;
      delete next.otherHead;
    }else if(state==='line'){
      next.savedHeadStyle=true;
    }
    const bbox=state==='line'?strokeBBox(o.ox,o.oy,o.pts):o.bbox;
    this.replace([withShapeBounds({...o,shape:next,bbox})]);
    return true;
  }
  private draw=(ctx:CanvasRenderingContext2D):void=>{
    const scalingPv=this.mode==='pvScale';
    if(this.objects.length===1&&bendable(this.selected))drawBezierControls(ctx,this.app,this.selected,false);
    if(this.objects.length===1&&this.selected?.kind==='stroke'&&this.selected.shape?.pv)drawPvControls(ctx,this.app,this.selected,scalingPv);
    const d=this.app.view.dpr;ctx.setTransform(d,0,0,d,0,0);ctx.lineWidth=1;ctx.strokeStyle='#315ca8';ctx.setLineDash([5,3]);
    const b=this.mode==='box'?{minX:Math.min(this.start.x,this.last.x),minY:Math.min(this.start.y,this.last.y),maxX:Math.max(this.start.x,this.last.x),maxY:Math.max(this.start.y,this.last.y)}:this.screenBox();
    if(!b)return;
    if(!scalingPv)ctx.strokeRect(b.minX,b.minY,b.maxX-b.minX,b.maxY-b.minY);
    ctx.setLineDash([]);
    if(this.mode==='box')return;
    if(this.imageSnap?.guides.length){
      const view=this.app.view;
      ctx.save();ctx.strokeStyle='#c9514e';
      for(const guide of this.imageSnap.guides){
        let a:Pt,b:Pt;
        if('columnX' in guide){
          const visible=view.worldBounds();
          a=view.toScreen(guide.columnX,visible.minY);b=view.toScreen(guide.columnX,visible.maxY);
          ctx.setLineDash([5,4]);
        }else{
          a=view.toScreen(guide.from.x,guide.from.y);b=view.toScreen(guide.to.x,guide.to.y);
          ctx.setLineDash([]);
        }
        ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
      }
      ctx.restore();
    }
    if(!scalingPv){
      ctx.beginPath();ctx.moveTo((b.minX+b.maxX)/2,b.minY);ctx.lineTo((b.minX+b.maxX)/2,b.minY-25);ctx.stroke();
    }
    const handles=this.handles();
    if(!scalingPv&&this.selected?.kind==='stroke'&&this.selected.shape?.pv){
      // На короткой дуге линии от вынесенных углов и центра идут под цветными квадратами.
      handles.sort((a,b)=>Number(pvHandle(a))-Number(pvHandle(b)));
    }
    for(const h of handles){
      if(scalingPv&&!pvHandle(h))continue;
      ctx.fillStyle=['amplitude','period','length','bend','endpoint','startpoint','control1','control2','axisX','axisY','axisNegX','axisNegY'].includes(h.name)?'#cf914d':'white';
      if(h.name==='pvScale')ctx.fillStyle='#ffd15c';
      if(h.anchor&&h.name!=='pivot'){
        if(h.name==='axisNegX'||h.name==='axisNegY')ctx.setLineDash([3,3]);
        ctx.beginPath();ctx.moveTo(h.anchor.x,h.anchor.y);ctx.lineTo(h.point.x,h.point.y);ctx.stroke();
        ctx.setLineDash([]);
      }
      if(h.name==='pivot'){
        ctx.save();if(this.pivotSnapped)ctx.strokeStyle='#cf914d';
        if(h.anchor&&(h.anchor.x!==h.point.x||h.anchor.y!==h.point.y)){
          ctx.beginPath();ctx.moveTo(h.point.x,h.point.y);ctx.lineTo(h.anchor.x,h.anchor.y);ctx.stroke();
          ctx.beginPath();ctx.arc(h.anchor.x,h.anchor.y,2,0,Math.PI*2);ctx.fillStyle=ctx.strokeStyle;ctx.fill();
        }
        ctx.beginPath();ctx.arc(h.point.x,h.point.y,6,0,Math.PI*2);ctx.fillStyle='rgba(255,255,255,.9)';ctx.fill();
        ctx.beginPath();ctx.moveTo(h.point.x-5,h.point.y);ctx.lineTo(h.point.x+5,h.point.y);ctx.moveTo(h.point.x,h.point.y-5);ctx.lineTo(h.point.x,h.point.y+5);ctx.stroke();ctx.restore();
      }
      else{ctx.beginPath();if(h.name==='rotate')ctx.arc(h.point.x,h.point.y,5,0,Math.PI*2);else ctx.rect(h.point.x-4,h.point.y-4,8,8);ctx.fill();ctx.stroke();}
    }
  };
}
