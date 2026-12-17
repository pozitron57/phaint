// Привязка без потери угла, ровный торец стрелки и математическая форма изотермы.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cellTarget, lineTarget, snapPoint, snapRadius, snapSegment } from '../src/core/snap.ts';
import { defaultSettings, mergeSettings } from '../src/core/settings.ts';
import { Doc } from '../src/core/doc.ts';
import { shapeData, shapePoints, rebuildShape, strokeLoops, arrowHeads } from '../src/core/shapes.ts';
import { makeStroke } from '../src/core/types.ts';
import { transformObject } from '../src/core/transform.ts';
import { encodeSvg, nativeSvgData } from '../src/files/codec.ts';

const nodes=mergeSettings({snapToCellMidpoints:false});

test('середины сторон и центры клеток включаются отдельно, у обычных узлов сохраняется приоритет',()=>{
  const settings=defaultSettings(),old=mergeSettings({grid:{step:25}});
  for(const s of [settings,old]){
    assert.ok(s.snapToCellMidpoints&&!s.snapToCellCenters);
    const d=s.grid.step;
    assert.deepEqual(cellTarget({x:-d/2,y:d+1},s),{x:-d/2,y:d});
    assert.deepEqual(cellTarget({x:-1,y:-d/2},s),{x:0,y:-d/2});
    assert.equal(cellTarget({x:d/2,y:d/2},s),undefined);
    assert.equal(cellTarget({x:1,y:0},s),undefined);
  }
  assert.deepEqual(cellTarget({x:3,y:16.5},old),{x:0,y:12.5});
  assert.equal(cellTarget({x:3.1,y:16.5},old),undefined);
  assert.equal(cellTarget({x:0,y:12},nodes),undefined);
  const centers=mergeSettings({...nodes,snapToCellCenters:true});
  assert.equal(cellTarget({x:0,y:12},centers),undefined);
  assert.deepEqual(cellTarget({x:10,y:-11},centers),{x:12,y:-12});
  assert.deepEqual(snapPoint({x:-25,y:3},25,{x:25,y:12.5}),{x:-25,y:12.5});
});

test('L/A находят крайние точки повёрнутого эллипса, если они видны и ближе сетки',()=>{
  const doc=new Doc(),shape={...shapeData('ellipse'),length:50,height:25,frame:{a:.8,b:.6,c:-.6,d:.8,e:0,f:0}};
  const ellipse=rebuildShape({...makeStroke(1,1,100,100,shapePoints(shape,2),'#315ca8'),shape});
  doc.replace([ellipse]);
  const dx=Math.hypot(40,15),dy=Math.hypot(30,20);
  for(const [x,y] of [[dx,900/dx],[900/dy,dy]])for(const sign of [-1,1]){
    const target={x:100+x*sign,y:100+y*sign};
    const q=lineTarget(doc,{x:target.x-1,y:target.y+1},nodes,1);
    assert.ok(q&&Math.hypot(q.x-target.x,q.y-target.y)<1e-8);
  }
  assert.equal(lineTarget(doc,{x:100,y:100},nodes,1),undefined);
  assert.equal(lineTarget(doc,{x:144,y:120},nodes,1),undefined);
  assert.deepEqual(lineTarget(doc,{x:122,y:132},defaultSettings(),1),{x:120,y:132});
  doc.replace([{...ellipse,clip:[{x:-60,y:-60},{x:0,y:-60},{x:0,y:60},{x:-60,y:60}]}]);
  assert.equal(lineTarget(doc,{x:142,y:121},nodes,1),undefined);
});

test('Alt меняет только конец; зафиксированное начало и угол Ctrl сохраняются',()=>{
  const start={x:13,y:-7},end={x:79,y:39};
  assert.deepEqual(snapPoint(start,24),{x:24,y:0});
  assert.deepEqual(snapSegment(start,end,24,true,false),{start,end:{x:72,y:48}});
  assert.deepEqual(snapSegment(start,end,24,false,false),{start,end});
  const anchor={x:24,y:0};
  for(const grid of [true,false,true]){
    assert.deepEqual(snapSegment(start,end,24,grid,false,anchor).start,anchor);
    assert.deepEqual(snapSegment(start,end,24,grid,true,anchor).start,anchor);
  }
  assert.deepEqual(snapSegment(start,end,24,false,false,anchor),{start:anchor,end});
  for(let degree=-180;degree<=180;degree+=2){
    const angle=degree*Math.PI/180,p={x:start.x+107*Math.cos(angle),y:start.y+107*Math.sin(angle)};
    const free=snapSegment(start,p,24,false,true),grid=snapSegment(start,p,24,true,true);
    const a=Math.atan2(free.end.y-free.start.y,free.end.x-free.start.x),b=Math.atan2(grid.end.y-grid.start.y,grid.end.x-grid.start.x);
    assert.ok(Math.abs(Math.sin(a-b))<1e-9);
    assert.ok(Math.abs(a/(Math.PI/12)-Math.round(a/(Math.PI/12)))<1e-9);
    assert.ok(Math.abs(Math.hypot(grid.end.x-grid.start.x,grid.end.y-grid.start.y)-96)<1e-9);
  }
});

test('середины четырёх сторон в одну клетку не мешают попадать в углы при любом масштабе',()=>{
  const doc=new Doc();
  const shape={...shapeData('rectangle'),length:-24,height:24,cornerRound:.6,filled:true};
  const rect=rebuildShape({...makeStroke(1,1,24,0,shapePoints(shape,4),'#315ca8'),shape});
  doc.replace([rect]);
  for(const p of [{x:12,y:0},{x:12,y:24},{x:0,y:12},{x:24,y:12}]){
    for(const scale of [.25,1,2]){
      assert.deepEqual(lineTarget(doc,{x:p.x+2,y:p.y+3},nodes,scale),p);
      assert.equal(lineTarget(doc,{x:2,y:4},nodes,scale),undefined);
    }
  }
  assert.deepEqual(lineTarget(doc,{x:12,y:-4.5},nodes,2),{x:12,y:0});
  assert.equal(lineTarget(doc,{x:12,y:-4.6},nodes,2),undefined);
  assert.equal(lineTarget(doc,{x:12,y:12},nodes,1),undefined);
  const other={...rect,id:2,z:2,ox:27};
  doc.apply([other],[]);
  assert.deepEqual(lineTarget(doc,{x:14,y:1},nodes,1),{x:15,y:0});
  doc.apply([],[other]);
  assert.deepEqual(lineTarget(doc,{x:14,y:1},nodes,1),{x:12,y:0});
});

test('положение середины задают поворот и растяжение прямоугольника, обрезанные точки недоступны',()=>{
  const doc=new Doc();
  const shape={...shapeData('rectangle'),length:30,height:40,frame:{a:1.6,b:1.2,c:-.6,d:.8,e:5,f:-1}};
  const rect=rebuildShape({...makeStroke(1,1,-100,200,shapePoints(shape,2),'#315ca8'),shape});
  doc.replace([rect]);
  assert.deepEqual(lineTarget(doc,{x:-70,y:216},nodes,1),{x:-71,y:217});
  doc.replace([{...rect,clip:[{x:-50,y:20},{x:60,y:20},{x:60,y:80},{x:-50,y:80}]}]);
  assert.equal(lineTarget(doc,{x:-70,y:216},nodes,1),undefined);
  assert.deepEqual(lineTarget(doc,{x:-94,y:248},nodes,1),{x:-95,y:249});
});

test('радиус от узла равен целому числу клеток, без привязки остаётся точным',()=>{
  assert.equal(snapRadius(49,20,-40,60),40);
  assert.equal(snapRadius(50,20,-40,60),60);
  assert.equal(snapRadius(6,20,-40,60),0);
  assert.equal(snapRadius(49.25,null,-40,60),49.25);
});

test('от свободного центра окружность прилипает ближайшим краем, эллипс — по каждой оси',()=>{
  const x=27,y=-8;
  assert.equal(snapRadius(68,24,x,y),69); // справа x = 96
  assert.equal(snapRadius(76,24,x,y),75); // слева x = −48
  assert.equal(snapRadius(79,24,x,y),80); // снизу y = 72
  assert.equal(snapRadius(65,24,x,y),64); // сверху y = −72
  assert.equal(snapRadius(68,24,x),69);
  assert.equal(snapRadius(68,24,y),64);
  assert.equal(snapRadius(0,24,x,y),0);
  assert.equal(snapRadius(2,24,2.25,24),2.25);
  assert.equal(snapRadius(68,24,12,-36),60); // центр в середине клетки
});

test('стержень стрелки до самой головки прямой и полной толщины при любом наклоне',()=>{
  for(const both of [false,true])for(const headType of ['filled','open'] as const)for(const angle of [0,1e-5,.14,.5,1.57,2.1,3.14,4.2,5.7]){
    const shape={...shapeData('arrow'),length:500*Math.cos(angle),height:500*Math.sin(angle),both,headType};
    const o=rebuildShape({...makeStroke(1,1,0,0,shapePoints(shape,8),'#315ca8'),shape});
    const shaft=strokeLoops(o)[0],head=arrowHeads(o)[0],n=shaft.length/2;
    const len=Math.hypot(o.pts[3],o.pts[4]),ux=o.pts[3]/len,uy=o.pts[4]/len;
    const tip=headType==='filled'?((head[0]+head[6])*ux+(head[1]+head[7])*uy)/2:len;
    let checked=0;
    for(let i=0;i<n;i++)for(const t of [.1,.3,.5,.7,.9]){
      // Проверяем саму квадратичную границу, включая сглаживание у стыка.
      const prev=(i+n-1)%n,next=(i+1)%n,u=1-t;
      const x=u*u*(shaft[2*prev]+shaft[2*i])/2+2*u*t*shaft[2*i]+t*t*(shaft[2*i]+shaft[2*next])/2;
      const y=u*u*(shaft[2*prev+1]+shaft[2*i+1])/2+2*u*t*shaft[2*i+1]+t*t*(shaft[2*i+1]+shaft[2*next+1])/2;
      const along=x*ux+y*uy,across=-x*uy+y*ux;
      if(along>tip-80&&along<tip-.001){assert.ok(Math.abs(Math.abs(across)-4)<.001,`изгиб стержня при ${angle}`);checked++;}
      assert.ok(along<=tip+.001,'торец не выходит за головку');
    }
    assert.ok(checked>0);
  }
});

test('гипербола: xy постоянно, симметрия y=x и редактируемый SVG после поворота',async()=>{
  const shape={...shapeData('hyperbola'),length:300,height:300},p=shapePoints(shape,4),n=p.length/3;
  assert.deepEqual([...p.slice(0,3)],[0,0,4]);assert.deepEqual([...p.slice(-3)],[300,300,4]);
  for(let i=0;i<n;i++){
    const x=.25+p[3*i]*3.75/300,y=4-p[3*i+1]*3.75/300,j=n-1-i;
    assert.ok(Math.abs(x*y-1)<1e-6);
    assert.ok(Math.abs(p[3*i]+p[3*j+1]-300)<.0001);
    if(i)assert.ok(p[3*i]>p[3*i-3]&&p[3*i+1]>p[3*i-2]);
  }
  const o=rebuildShape({...makeStroke(1,1,100,100,p,'#315ca8'),shape,dash:{length:16,gap:12,round:true}});
  const rotated=transformObject(o,{a:0,b:2,c:-2,d:0,e:20,f:30},true);
  const data={objects:[rotated],grid:{enabled:true,step:24},view:{x:0,y:0,scale:1,rotSteps:0}};
  assert.deepEqual(await nativeSvgData(await encodeSvg(data)),data);
});
