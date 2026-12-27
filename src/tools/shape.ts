// Фигуры: параметры остаются редактируемыми после фиксации и открытия SVG.
// Парабола задаётся концами и точкой изгиба. С Shift рисуем из вершины за один жест.
import { t } from '../core/language.ts';
import type { App } from '../app.ts';
import { arrowHeadStyle, inkDash, rebuildShape, shapeData, shapePoints, withShapeBounds, type ShapeKind, type ShapeData } from '../core/shapes.ts';
import type { StrokeObj } from '../core/types.ts';
import { objPath } from '../view/draw.ts';
import { matApply, matInvert, type Pt } from '../core/geom.ts';
import type { DocChange } from '../core/doc.ts';
import { bendable, nextControlIndex, drawBezierControls, withoutControlAt } from './bezier.ts';
import type { PenSample, Tool } from './tool.ts';
import { cellTarget, gridSnap, lineTarget, snapPoint, snapRadius, snapSegment, usesCellTargets } from '../core/snap.ts';
import { pvAxes, type PvAxes } from '../core/pv.ts';
import { drawPvGuide, pvEnd, pvStart } from './pv.ts';

const SNAP_PAUSE_MS=200;
const PEN_JITTER_PX=1.5;

export class ShapeTool implements Tool {
  readonly id: ShapeKind;
  private app:App;
  private start:Pt|null=null;
  private tip:Pt|null=null;
  private stage=0;
  private ctrl=false;
  private alt=false;
  private origin:Pt|null=null;
  private snappedStart=false;
  private snapGuide?:Pt;
  private lastMotion?:Pt;
  private snapTimer?:number;
  private parabolaEnd:Pt|null=null;
  private shape:ShapeData;
  private lastId:number|null=null;
  private curveOriginal:StrokeObj|null=null;
  private curveIndex=0;
  private curveGroup:object={};
  private showControls=false;
  private intersection=false;
  constructor(app:App,id:ShapeKind){
    this.app=app;this.id=id;this.shape=shapeData(id);
    this.refreshGuide();
  }
  get pending():boolean{return this.start!==null;}
  get axes():PvAxes|undefined {
    if((this.id==='hyperbola'||this.id==='adiabat')&&this.app.curveAxesId!==undefined){
      return pvAxes(this.app.doc.get(this.app.curveAxesId));
    }
  }
  private get isLine():boolean{return this.id==='line'||this.id==='arrow';}
  private target(p:Pt):Pt|undefined {
    const {doc,settings,view}=this.app;
    return this.isLine?lineTarget(doc,p,settings,view.scale):cellTarget(p,settings);
  }
  private refreshGuide(sample?:PenSample):void {
    // До касания подсвечиваем только первый угол R и центр O. В L/A ищем привязку при рисовании.
    if(this.start||(this.id!=='rectangle'&&this.id!=='ellipse'))return;
    const {input,settings,view}=this.app,hover=input.hoverPoint;
    // После отпускания клавиши в последнем отсчёте пера ещё может оставаться старый модификатор.
    const snap=hover&&gridSnap(settings.snapToGrid,input.held('gesture.grid',sample))&&
      !input.held('gesture.select',sample)&&!input.held('gesture.selectionBox',sample);
    const point=snap?cellTarget(view.toWorld(hover.x,hover.y),settings):undefined;
    if(point?.x===this.snapGuide?.x&&point?.y===this.snapGuide?.y)return;
    this.snapGuide=point;
    this.app.renderer.setLive(point?this.draw:null);
  }
  hover(s:PenSample|null):void {
    if(usesCellTargets(this.id)){this.refreshGuide(s??undefined);return;}
    if(this.start||!this.axes)return;
    this.readModifiers(s??undefined);
    this.app.renderer.setLive(this.draw);
  }
  viewChanged():void {this.refreshGuide();}
  begin(s:PenSample):void {
    const last=this.lastId===null?undefined:this.app.doc.get(this.lastId);
    if(this.app.input.held('gesture.bezier',s)&&this.isLine&&bendable(last)){
      this.curveOriginal=last;this.curveGroup={};
      this.curveIndex=nextControlIndex(this.app,last,s);
      this.showControls=true;this.app.renderer.settle();this.app.renderer.busy=true;this.app.renderer.setLive(this.draw);this.move([s]);return;
    }
    this.showControls=false;
    this.readModifiers(s);
    if(this.id==='parabola'&&this.stage===1){this.stage=2;this.move([s]);return;}
    this.start=this.app.view.toWorld(s.x,s.y);this.tip=this.start;this.stage=0;this.parabolaEnd=null;
    // Начало или центр фиксируется один раз. Поздний Alt меняет лишь привязку конца или радиуса.
    this.snappedStart=gridSnap(this.app.settings.snapToGrid,this.alt);
    this.snapGuide=this.snappedStart&&usesCellTargets(this.id)?this.target(this.start):undefined;
    this.origin=this.snapGuide??(this.snappedStart?snapPoint(this.start,this.app.settings.grid.step):this.start);
    if(!this.isLine&&this.id!=='coordinates')this.tip=this.origin;
    this.shape=shapeData(this.id,this.app.settings.grid.step);
    const axes=this.axes;
    if(axes){
      const gamma=this.id==='adiabat'?this.app.settings.hyperbola.gamma:1;
      const branch=pvStart(this.app,axes,this.start,gamma,this.alt);
      if(!branch){this.cancel();this.app.hud.toast(t('tool.insideAxes'));return;}
      this.shape.pv=branch.pv;
      this.shape.frame=branch.frame;
      this.origin={x:axes.frame.e,y:axes.frame.f};
      this.tip=this.start;
    }
    this.app.renderer.settle();this.app.renderer.busy=true;this.update();
    this.app.renderer.setLive(this.draw);
  }
  move(samples:PenSample[]):void {
    const s=samples.at(-1);if(!s)return;
    if(this.curveOriginal){
      const o=this.curveOriginal,shape={...o.shape!},p=this.app.view.toWorld(s.x,s.y);
      const controls=[...(shape.controls??[])];controls[this.curveIndex]=matApply(matInvert(shape.frame),p.x-o.ox,p.y-o.oy);shape.controls=controls;
      const current=this.app.doc.get(o.id);if(!current)return;
      if(current.kind==='stroke'&&JSON.stringify(current.shape?.controls)===JSON.stringify(controls))return;
      this.app.history.commit({added:[rebuildShape(o,shape)],removed:[current]},this.curveGroup);return;
    }
    if(!this.start)return;
    this.readModifiers(s);
    if(s.released)this.clearMotion();
    else if(usesCellTargets(this.id)||this.id==='coordinates'||(this.id==='parabola'&&this.stage===0)||this.shape.pv)this.trackMotion(s);
    this.tip=this.app.view.toWorld(s.x,s.y);this.update();
  }
  /** Считаем смещение от последнего заметного движения в экранных пикселях.
   * Изменение нажима и дрожание пера не отодвигают привязку, медленное движение накапливается. */
  private trackMotion(s:PenSample):void {
    const p=this.lastMotion;
    if(p&&Math.hypot(s.x-p.x,s.y-p.y)<PEN_JITTER_PX)return;
    this.lastMotion={x:s.x,y:s.y};
    window.clearTimeout(this.snapTimer);
    this.snapTimer=window.setTimeout(()=>{
      this.snapTimer=undefined;
      this.update();
    },SNAP_PAUSE_MS);
  }
  private clearMotion():void {
    window.clearTimeout(this.snapTimer);
    this.snapTimer=undefined;this.lastMotion=undefined;
  }
  private readModifiers(s?:PenSample):void {
    this.ctrl=this.app.input.held(this.id==='ellipse'?'gesture.ellipse':this.id==='rectangle'?'gesture.square':this.id==='parabola'?'gesture.parabola':'gesture.angle',s);
    this.alt=this.app.input.held('gesture.grid',s);
  }
  modifiersChanged():void{this.readModifiers();this.update();}
  secondary(s:PenSample):void {
    if(!this.showControls||this.start||this.curveOriginal||this.lastId===null)return;
    const o=this.app.doc.get(this.lastId);if(!bendable(o))return;
    const next=withoutControlAt(this.app,o,s);if(next)this.app.history.commit({added:[next],removed:[o]});
  }
  settingsChanged():void{this.update();}
  private update():void {
    if(!this.start||!this.tip){
      if(this.axes)this.app.renderer.invalidateLive();
      else this.refreshGuide();
      return;
    }
    const dx=this.tip.x-this.origin!.x,dy=this.tip.y-this.origin!.y,s=this.shape;
    const settled=this.snapTimer===undefined;
    const snap=settled&&gridSnap(this.app.settings.snapToGrid,this.alt);
    if(this.id==='parabola'&&this.stage>0){
      s.length=this.parabolaEnd!.x;s.height=this.ctrl?0:this.parabolaEnd!.y;
      const t=Math.max(.1,Math.min(.9,Math.abs(s.length)>.01?dx/s.length:.5));
      if(this.stage===2)s.bend=(dy-s.height*t)/(4*t*(1-t));
    } else if(this.id==='ellipse'){
      const {x,y}=this.origin!,{grid,snapToCellMidpoints}=this.app.settings;
      // От свободного центра по-прежнему привязываем ближайший край к линии сетки.
      const step=snap?grid.step/(this.snappedStart&&snapToCellMidpoints?2:1):null;
      // Даже при неподвижном пере привязанный центр может оказаться дальше половины клетки.
      if(this.tip.x===this.start.x&&this.tip.y===this.start.y)s.length=s.height=0;
      else if(this.ctrl){
        s.length=snapRadius(Math.abs(dx),step,x);
        s.height=snapRadius(Math.abs(dy),step,y);
      }else s.length=s.height=snapRadius(Math.hypot(dx,dy),step,x,y);
    } else if(this.id==='rectangle'){
      // От первого угла откладываем целые клетки, сохраняя сдвиг на полклетки.
      const end=snap?snapPoint(this.tip,this.app.settings.grid.step,this.snappedStart?this.origin!:undefined):this.tip;
      s.length=end.x-this.origin!.x;s.height=end.y-this.origin!.y;
      if(this.ctrl){
        const side=Math.max(Math.abs(s.length),Math.abs(s.height));
        s.length=dx<0?-side:side;s.height=dy<0?-side:side;
      }
      const {cornerRound,filled}=this.app.settings.rectangle;
      s.cornerRound=cornerRound;s.filled=filled;
    } else if(this.id==='sine'){
      s.period=this.app.settings.sine.period;s.amplitude=this.app.settings.sine.amplitude;
      s.cycles=Math.min(1000,Math.abs(dx)/s.period);s.frame.a=dx<0?-1:1;
    } else if(this.id==='parabola'){
      const end=snap?snapPoint(this.tip,this.app.settings.grid.step):this.tip;
      s.length=end.x-this.origin!.x;s.height=end.y-this.origin!.y;
      // При bend = −height/4 в shapePoints остаётся y = height·t² с горизонтальной касательной в начале.
      s.bend=this.ctrl?-s.height/4:-Math.hypot(s.length,s.height)*.3;
    } else if(this.id==='hyperbola'||this.id==='adiabat'){
      if(this.id==='adiabat')s.gamma=this.app.settings.hyperbola.gamma;
      if(s.pv){
        const frame={...s.frame,e:this.origin!.x,f:this.origin!.y};
        const local=matApply(matInvert(s.frame),dx,dy);
        const atStart=Math.hypot(this.tip.x-this.start.x,this.tip.y-this.start.y)*this.app.view.scale<.5;
        const end=atStart?{ratio:s.pv.start,snapped:false}:pvEnd(this.app,frame,s.pv,s.gamma??1,local,this.alt||!settled);
        s.pv={...s.pv,end:end.ratio};
        this.intersection=end.snapped;
      }else{
        // При движении из верхнего левого угла правая граница идёт за пером.
        s.length=s.height=Math.max(Math.abs(dx),Math.abs(dy));
        if(dx>0&&dy>dx)s.xLimit=dx;
        else delete s.xLimit;
        s.frame.a=dx<0?-1:1;s.frame.d=dy<0?-1:1;
      }
    } else if(this.id==='coordinates'){
      // Касание — вертикальный наконечник; движущийся конец — горизонтальный.
      // Ноль имеет x первой точки и y второй, поэтому направление жеста задаёт четверть.
      const end=snap?snapPoint(this.tip,this.app.settings.grid.step):this.tip;
      s.length=end.x-this.origin!.x;s.height=this.origin!.y-end.y;
    } else {
      this.snapGuide=snap&&!this.ctrl?this.target(this.tip):undefined;
      const end=this.snapGuide??snapSegment(this.start,this.tip,this.app.settings.grid.step,snap,this.ctrl,this.origin!).end;
      s.length=end.x-this.origin!.x;s.height=end.y-this.origin!.y;
    }
    if(this.id==='arrow'||this.id==='coordinates'){
      s.both=this.id==='arrow'&&this.app.settings.arrow.both;
      Object.assign(s,arrowHeadStyle(this.app.arrowHeadSettings(this.id,s.both)));
    }
    this.app.renderer.invalidateLive();
  }
  private object(id:number,z:number):StrokeObj {
    const b=this.app.ink,s={...this.shape,frame:{...this.shape.frame}},pts=shapePoints(s,b.width);
    const oy=this.origin!.y-(this.id==='coordinates'?s.height:0);
    return withShapeBounds({kind:'stroke',id,z,ox:this.origin!.x,oy,pts,color:b.color,shape:s,
      ...(b.dashed?{dash:inkDash(b,b.width)}:{})});
  }
  end():void {
    if(this.curveOriginal){this.app.history.endGroup(this.curveGroup);this.curveOriginal=null;this.app.renderer.busy=false;this.app.renderer.invalidateLive();return;}
    if(!this.start)return;
    // При потере контакта нет pointerup. Привязываем конец до перехода к изгибу параболы.
    if(this.snapTimer!==undefined){this.clearMotion();this.update();}
    if(this.id==='parabola'&&this.stage===0){
      const {length,height}=this.shape;
      if(!length&&!height){this.cancel();return;}
      if(!this.ctrl){
        this.parabolaEnd={x:length,y:height};this.stage=1;
        this.app.renderer.busy=false;
        const hint=this.app.actions.hint('gesture.parabola');
        this.app.hud.toast(t('tool.parabolaDragToSetCurvature')+(hint?' · '+hint+t('tool.toLevelEndpoints'):''));
        return;
      }
    }
    this.finishPending();
  }
  finishPending():void {
    if(!this.start)return;
    if((this.id==='rectangle'||this.id==='ellipse')&&(!this.shape.length||!this.shape.height)){this.cancel();return;}
    if(this.shape.pv&&Math.abs(this.shape.pv.end/this.shape.pv.start-1)<1e-9){this.cancel();return;}
    const {doc,history}=this.app,o=this.object(doc.nextId(),doc.topZ());history.commit({added:[o],removed:[]});this.cancel();this.lastId=o.id;
    if(this.id==='arrow'||this.id==='coordinates')this.app.recentArrow=o;
    if(this.id==='coordinates')this.app.curveAxesId=o.id;
  }
  cancel():void{
    this.clearMotion();
    if(this.curveOriginal)this.app.history.cancelGroup(this.curveGroup);
    this.curveOriginal=null;this.showControls=false;this.start=this.tip=this.parabolaEnd=this.origin=null;this.stage=0;this.intersection=false;
    this.snapGuide=undefined;
    this.app.renderer.busy=false;this.app.renderer.setLive(this.axes?this.draw:null);
  }
  changed(change:DocChange):void {
    if(change.reset){this.clearMotion();this.lastId=null;this.showControls=false;this.snapGuide=undefined;this.app.renderer.setLive(null);}
    else if(!this.start&&(this.id==='hyperbola'||this.id==='adiabat'))this.app.renderer.setLive(this.axes?this.draw:null);
    else if(this.showControls)this.app.renderer.invalidateLive();
    else this.refreshGuide();
  }
  private draw=(ctx:CanvasRenderingContext2D):void=>{
    if(this.showControls&&this.lastId!==null){const o=this.app.doc.get(this.lastId);if(bendable(o))drawBezierControls(ctx,this.app,o);return;}
    const axes=this.axes;
    if(axes){
      const gamma=this.id==='adiabat'?this.app.settings.hyperbola.gamma:1;
      const hover=this.app.input.hoverPoint;
      const point=hover&&this.app.view.toWorld(hover.x,hover.y);
      const branch=this.start?this.shape:point?pvStart(this.app,axes,point,gamma,this.alt):undefined;
      drawPvGuide(ctx,this.app,axes,branch,gamma,this.intersection);
    }
    if(this.start){
      const o=this.object(0,0);this.app.renderer.place(ctx,o.ox,o.oy);ctx.fillStyle=o.color;ctx.fill(objPath(o));
    }
    if(this.snapGuide){
      const px=1/this.app.view.scale;
      this.app.renderer.place(ctx,this.snapGuide.x,this.snapGuide.y);
      ctx.beginPath();ctx.arc(0,0,4.5*px,0,2*Math.PI);
      ctx.fillStyle='#ffd15c';ctx.fill();ctx.strokeStyle='#315ca8';ctx.lineWidth=1.5*px;ctx.stroke();
    }
  };
}
