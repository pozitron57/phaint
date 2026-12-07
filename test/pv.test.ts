// Кривые на осях C: точка контакта, ход пера, масштаб от нуля и параметры после обмена SVG.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matApply, matInvert } from '../src/core/geom.ts';
import { dragPvScale, fitPvArc, nearestPvRatio, pvAtDiagonal, pvAxes, pvAxisHeight, pvIntersection, pvPoint, pvThrough } from '../src/core/pv.ts';
import { identity, rebuildShape, shapeData, shapePoints } from '../src/core/shapes.ts';
import { transformObject } from '../src/core/transform.ts';
import { makeStroke } from '../src/core/types.ts';
import { decodeData, encodeData, encodeSvg, nativeSvgData } from '../src/files/codec.ts';

const near=(a:number,b:number,tolerance=1e-5)=>assert.ok(Math.abs(a-b)<tolerance, `${a} ≠ ${b}`);

test('pV: оси задают ноль и направления во всех четвертях после поворота и растяжения',()=>{
  for(const length of [-500,500])for(const height of [-300,300]){
    const shape={...shapeData('coordinates'),length,height};
    const axes={...makeStroke(1,1,60,470,shapePoints(shape,4),'#000000'),shape};
    const moved=transformObject(axes,{a:2,b:1,c:1,d:-1,e:30,f:450},true);
    assert.equal(moved.kind,'stroke');
    const {frame,width,height:h}=pvAxes(moved)!;
    near(frame.e,moved.ox);near(frame.f,moved.oy);
    near(Math.hypot(frame.a,frame.b),1);near(Math.hypot(frame.c,frame.d),1);
    near(frame.a*frame.c+frame.b*frame.d,0);
    const v=matApply(frame,width,0),p=matApply(frame,0,h);
    near(v.x-moved.ox,moved.pts[3],.001);near(p.y-moved.oy,moved.pts[7],.001);
  }
  assert.equal(pvThrough({x:0,y:70},5/3),undefined);
  assert.equal(pvThrough({x:200,y:-1},1),undefined);
});

test('pV: произвольная часть ветви в обе стороны, проекция на крутой и пологий участки',()=>{
  for(const gamma of [1,7/5,5/3,3]){
    const arc=pvThrough({x:48,y:144},gamma)!;
    for(const x of [12,48,72,480]){
      const y=144*(48/x)**gamma;
      // Смещение на 2 px по нормали к кривой проецируется в ту же точку.
      const a=gamma*y/x,dy=2/Math.hypot(a,1);
      const end=nearestPvRatio({x:x+a*dy,y:y+dy},arc.diagonal,gamma,identity());
      near(end*arc.diagonal,x);
      const shape={...shapeData('adiabat'),gamma,pv:{...arc,end}};
      const pts=shapePoints(shape,3);
      near(pts[0],48);near(pts[1],144);
      near(pts.at(-3)!,x);near(pts.at(-2)!,y,.001);
      for(let i=0;i<pts.length;i+=3)near(pts[i+1]/144*(pts[i]/48)**gamma,1);
    }
  }
});

test('pV: смена константы сохраняет обе абсциссы у любой дуги, в том числе по одну сторону от биссектрисы',()=>{
  for(const gamma of [1,7/5,5/3,3])for(const [start,end] of [[.5,2.25],[2.25,.5],[.3,.7],[2,1.4]]){
    const initial={diagonal:100,start,end};
    for(const d of [1e-6,40,100,135,280]){
      const next=pvAtDiagonal(initial,d);
      for(const key of ['start','end'] as const){
        const p=pvPoint(d,gamma,next[key]),before=pvPoint(100,gamma,initial[key]);
        near(p.x,before.x);
        near(p.y/(before.y*(d/100)**(gamma+1)),1);
      }
      assert.equal(next.start<next.end,start<end);
    }
  }
});

test('pV: жёлтая ручка сохраняет X, смена γ сохраняет ручку, SVG — редактируемость',async()=>{
  const pv={diagonal:140,start:.6,end:1.7},shape={...shapeData('adiabat'),pv};
  const o={...makeStroke(1,1,290,380,shapePoints(shape,3),'#315ca8'),shape};
  const scaled=rebuildShape(o,{...shape,pv:pvAtDiagonal(pv,210)});
  for(const i of [0,o.pts.length-3]){
    near(scaled.pts[i],o.pts[i]);
    near(scaled.pts[i+1],1.5**(1+shape.gamma!)*o.pts[i+1],.001);
  }
  const transformed=transformObject(scaled,{a:-.9,b:1,c:.4,d:.8,e:0,f:80},true);
  assert.equal(transformed.kind,'stroke');
  const changed=rebuildShape(transformed,{...transformed.shape!,gamma:7/5});
  assert.equal(changed.shape?.pv?.diagonal,210);
  const start=matApply(matInvert(changed.shape!.frame),changed.pts[0],changed.pts[1]);
  near(start.x,84,.001);near(start.y,210*.4**(-7/5),.001);
  const data={objects:[changed],grid:{enabled:true,step:24},view:{x:0,y:0,scale:1,rotSteps:0}};
  const raw=JSON.parse(encodeData(data));assert.equal(raw.version,14);
  assert.deepEqual(await nativeSvgData(await encodeSvg(data)),data);
  for(const bad of [0,-1,null,'1']){
    raw.objects[0].shape.pv.start=bad;
    assert.throws(()=>decodeData(JSON.stringify(raw)));
  }
});

test('pV: жёлтая ручка отражает ветвь через каждую ось и через ноль даже после поворота',()=>{
  for(const frame of [{...identity(),d:-1},{a:.8,b:.6,c:1.2,d:-1.6,e:35,f:-24}]){
    const drag=(x:number,y:number)=>({x:frame.a*x+frame.c*y,y:frame.b*x+frame.d*y});
    const above=dragPvScale(frame,120,drag(40,40));
    near(above.diagonal,160);assert.equal(above.frame,frame);
    const below=dragPvScale(frame,120,drag(20,-260));
    near(below.diagonal,140);
    assert.deepEqual(below.frame,{...frame,c:-frame.c,d:-frame.d});
    const back=dragPvScale(below.frame,140,drag(-20,260));
    near(back.diagonal,120);assert.deepEqual(back.frame,frame);
    const left=dragPvScale(frame,120,drag(-240,0));
    near(left.diagonal,120);
    assert.deepEqual(left.frame,{...frame,a:-frame.a,b:-frame.b});
    const right=dragPvScale(left.frame,120,drag(240,0));
    near(right.diagonal,120);assert.deepEqual(right.frame,frame);
    const throughZero=dragPvScale(frame,120,drag(-240,-240));
    near(throughZero.diagonal,120);
    assert.deepEqual(throughZero.frame,{...frame,a:-frame.a,b:-frame.b,c:-frame.c,d:-frame.d});
    const acrossX=dragPvScale(left.frame,120,drag(0,-240));
    assert.deepEqual(acrossX.frame,throughZero.frame);
    near(acrossX.diagonal,120);
  }
});

test('pV: обе абсциссы постоянны до предела в 125% полуоси Y или полутора клеток от края',()=>{
  const frame={...identity(),d:-1,e:100,f:500};
  for(const gamma of [1,7/5,5/3,3])for(const reversed of [false,true]){
    const arc={diagonal:80,start:reversed ? 3 : .8,end:reversed ? .8 : 3};
    for(const axisHeight of [240,480,Infinity]){
      const next=fitPvArc(arc,900,gamma,frame,900,640,24,axisHeight)!;
      const [lo,hi]=[next.start,next.end].sort((a,b)=>a-b);
      assert.equal(next.start>next.end,reversed);
      const y=Math.min(axisHeight*1.25,500-36);
      near(pvPoint(next.diagonal,gamma,lo).y,y);
      near(next.diagonal*lo,64);near(next.diagonal*hi,240);
      near(pvPoint(next.diagonal,gamma,hi).y,y*(64/240)**gamma);
      const fromZero=fitPvArc(pvAtDiagonal(arc,1e-6),900,gamma,frame,900,640,24,axisHeight)!;
      near(fromZero.diagonal,next.diagonal);
      assert.deepEqual(fitPvArc(arc,50,gamma,frame,900,640,24,axisHeight),pvAtDiagonal(arc,50));
    }
  }
});

test('pV: высота берётся по стороне ветви с учётом растяжения и отражения',()=>{
  const frame={a:.8,b:.6,c:.6,d:-.8,e:450,f:350};
  const axes={frame,width:300,height:240,negativeWidth:0,negativeHeight:120};
  const stretched={...frame,c:1.2,d:-1.6},flipped={...frame,c:-1.2,d:1.6};
  near(pvAxisHeight(axes,stretched),120);
  near(pvAxisHeight(axes,flipped),60);
  near(pvAxisHeight({...axes,negativeHeight:0},flipped),120);
  for(const m of [stretched,flipped]){
    const arc=fitPvArc({diagonal:40,start:.8,end:2},500,5/3,m,900,700,24,pvAxisHeight(axes,m))!;
    const p=pvPoint(arc.diagonal,5/3,arc.start);
    near(p.x,32);near(p.y*2,1.25*(m===stretched?240:120));
  }
});

test('pV: концы видны на повёрнутом холсте при увеличении, отражении и смещении нуля',()=>{
  for(const sx of [-1,1])for(const sy of [-1,1])for(const angle of [0,Math.PI/8,Math.PI/2,Math.PI]){
    const c=2*Math.cos(angle),s=2*Math.sin(angle);
    const frame={a:sx*c,b:sx*s,c:-sy*s,d:sy*c,e:970,f:680};
    const arc=fitPvArc({diagonal:80,start:.5,end:3},450,5/3,frame,2000,1500,48)!;
    assert.ok(arc.start<arc.end);
    near(arc.diagonal*arc.start,40);near(arc.diagonal*arc.end,240);
    for(const ratio of [arc.start,arc.end,1]){
      const p=pvPoint(arc.diagonal,5/3,ratio),q=matApply(frame,p.x,p.y);
      assert.ok(q.x>=72-1e-5&&q.x<=1928+1e-5&&q.y>=72-1e-5&&q.y<=1428+1e-5);
    }
  }
  const view={...identity(),e:-120,f:90};
  const arc=fitPvArc({diagonal:180,start:1,end:2},90,1,view,1000,760,24)!;
  near(arc.diagonal-120,36);near(arc.diagonal*arc.start,180);
  assert.equal(fitPvArc(arc,90,1,{...view,a:-1},1000,760,24),undefined);
});

test('pV: обе адиабаты замыкают цикл Карно на двух изотермах',()=>{
  const gamma=5/3,hot=192,cold=156;
  for(const x of [120,250]){
    const a=pvPoint(hot,1,x/hot),d=pvThrough(a,gamma)!.diagonal;
    near(pvIntersection(d,gamma,hot,1)!,x);
    const v=pvIntersection(cold,1,d,gamma)!;
    near(v/x,(hot/cold)**(2/(gamma-1)));
    near(pvPoint(cold,1,v/cold).y,pvPoint(d,gamma,v/d).y);
  }
  assert.equal(pvIntersection(cold,1,hot,1),undefined);
});
