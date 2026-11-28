// Регрессия точек над буквами: дрожь при касании не превращается в тонкий штрих.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { widthFactor, type PenSettings } from '../src/core/brush.ts';
import { StrokeBuilder } from '../src/core/stroke-builder.ts';

const settings:PenSettings={width:3.75,color:'#315ca8',pressure:.7,curve:.7,smoothing:.3,taper:.11,speed:.61};
const identity=(x:number,y:number)=>({x,y});

test('точка: настройки пользователя и дрожь при отрыве',()=>{
  for(const dx of [0,.5,1.3,1.8,2.5,3.8]){
    const b=new StrokeBuilder(settings,identity,1,100,100);
    b.add(100,100,.09,0);b.add(100+dx,100,.15,16);b.add(100+dx,100,.15,24);
    const pts=b.finish()!;
    assert.equal(pts.length,3,`касание со смещением ${dx} px остаётся точкой`);
    assert.deepEqual(Array.from(pts),[0,0,3.75],'полная толщина, центр в месте касания');
  }
});

test('точка: долгая дрожь на месте и сильное сужение не уменьшают диаметр',()=>{
  for(const smoothing of [0,.3,1]){
    const b=new StrokeBuilder({...settings,smoothing,taper:1,speed:1},identity,1,0,0);
    b.add(0,0,.09,0);
    for(let i=1;i<=80;i++)b.add(i%2?2.5:-2.5,Math.sin(i)*.5,.12,i*8);
    assert.deepEqual(Array.from(b.finish()!),[0,0,3.75]);
  }
});

test('точка: короткий пик нажима учитывается без усреднения и сужения',()=>{
  const b=new StrokeBuilder(settings,identity,1,0,0);
  b.add(0,0,.09,0);b.add(.7,.4,1,8);b.add(.1,.1,.09,16);
  const pts=b.finish()!;
  assert.equal(pts.length,3);
  assert.ok(Math.abs(pts[2]-settings.width*widthFactor(settings,1,0))<1e-6);
  assert.ok(pts[2]>settings.width,'сильным нажимом можно увеличить точку');
});

test('точка: диаметр в единицах холста при разном масштабе и отключённом нажиме',()=>{
  for(const scale of [.25,1,4])for(const pressure of [0,.7,1]){
    const b=new StrokeBuilder({...settings,pressure},(x,y)=>({x:x/scale,y:y/scale}),scale,0,0);
    b.add(0,0,.09,0);b.add(.6,.3,.09,8);
    assert.deepEqual(Array.from(b.finish()!),[0,0,3.75]);
  }
});

test('обычный штрих: выход из области касания окончателен, даже если перо вернулось',()=>{
  for(const smoothing of [0,.3,1]){
    const b=new StrokeBuilder({...settings,smoothing},identity,1,0,0);
    b.add(0,0,.1,0);b.add(20,0,.4,16);b.add(0,0,.1,32);
    assert.ok(b.finish()!.length>3,'петля не стала точкой');
  }
  const wide=new StrokeBuilder({...settings,width:60},identity,1,0,0);
  wide.add(0,0,.2,0);wide.add(10,0,.7,16);
  assert.ok(wide.finish()!.length>3,'широкая кисть не превращает явное движение в точку');
});

test('обычный штрих: сужение концов сохраняется, предпросмотр не портит геометрию',()=>{
  const b=new StrokeBuilder({...settings,smoothing:0,pressure:0,speed:0},identity,1,0,0);
  for(let i=0;i<=100;i++){b.add(i,0,.5,i*8);b.previewPoints();b.previewLoops();}
  const pts=b.finish()!;
  assert.equal(pts[2],settings.width*.25);
  assert.equal(pts.at(-1),settings.width*.25);
  assert.equal(Math.max(...Array.from(pts).filter((_,i)=>i%3===2)),settings.width);
  assert.equal(pts.at(-3),100);
});

test('маленький оборот сохраняет реальную траекторию и полную ширину при слабом нажиме', () => {
  for (const scale of [.5, 1, 4]) for (const direction of [-1, 1]) for (const steps of [4, 48]) {
    const radius = 1.25;
    // Масштаб и поворот вида на 90°. При частом вводе соседние отсчёты ближе шага прореживания.
    const b = new StrokeBuilder({...settings, smoothing:1, taper:1}, (x,y) => ({x:y/scale, y:-x/scale}), scale, 100, 200);
    for (let i=0; i<=2*steps; i++) {
      const a = direction * i * 2*Math.PI/steps;
      b.add(100 + radius*(Math.cos(a)-1), 200 + radius*Math.sin(a), .12, i*9);
      if (i===steps) {
        const live = b.previewPoints();
        assert.ok(live.length >= 12 && live[2] === settings.width, 'Один оборот уже виден полной кистью');
      }
    }
    const pts = b.finish()!;
    const xs = pts.filter((_,i) => i%3===0), ys = pts.filter((_,i) => i%3===1);
    for (const axis of [xs,ys]) assert.ok((Math.max(...axis)-Math.min(...axis))*scale > 2*radius-.25);
    assert.ok(pts.filter((_,i) => i%3===2).every(w => w===settings.width));
  }
});

test('плотно снятый неровный оборот из центра не схлопывается даже целиком внутри допуска тапа', () => {
  const b = new StrokeBuilder(settings,identity,1,0,0);
  b.add(0,0,.12,0);
  for (let i=0; i<=192; i++) {
    const angle=i*2*Math.PI/192, radius=3.78+.12*Math.cos(3*angle);
    b.add(radius*Math.cos(angle),radius*Math.sin(angle),.12,8+i*4);
  }
  const pts=b.finish()!;
  assert.ok(pts.length>12 && pts[2]===settings.width);
  assert.ok(Math.max(...pts.filter((_,i)=>i%3===1))>3.5);
});

test('долгая дрожь и отрыв по диагонали остаются тапом, после удержания всё ещё можно нарисовать круг', () => {
  const build = () => {
    const b = new StrokeBuilder(settings,identity,1,0,0);
    b.add(0,0,.1,0);
    for (let i=1; i<=400; i++) b.add(Math.sin(i*7)*.43 + (i%2?1.3:-1.3), Math.sin(i*5)*.42, .12, i*8);
    return b;
  };
  const tap = build();
  tap.add(2.7,2.2,.12,3300);
  assert.deepEqual(Array.from(tap.finish()!),[0,0,settings.width]);
  const b = build();
  for (let i=0; i<=32; i++) {
    const a=i*Math.PI/8;
    b.add(1.6*Math.cos(a),1.2*Math.sin(a),i===28?1:.12,3300+i*16);
  }
  const pts = b.finish()!;
  assert.ok(pts.length>3 && Math.max(...pts.filter((_,i)=>i%3===2))>settings.width);
});

test('короткая прямая остаётся обычным штрихом, а закрашенный кружок можно продолжить линией', () => {
  const pen = {...settings,smoothing:0,pressure:0,speed:0,taper:1};
  const line = new StrokeBuilder(pen,identity,1,0,0);
  line.add(0,0,.2,0); line.add(5,0,.2,16); line.add(0,0,.2,32);
  const ordinary = line.finish()!;
  assert.ok(ordinary.length>3 && ordinary[2]<pen.width && ordinary.at(-1)!<pen.width);
  const b = new StrokeBuilder(pen,identity,1,0,0);
  // Диаметр 5 px пересекает допуск тапа до завершения оборота.
  for (let i=0; i<=24; i++) {
    const a=i*Math.PI/12;
    b.add(2.5*(Math.cos(a)-1),2.5*Math.sin(a),.2,i*8);
  }
  const circle = b.previewPoints();
  assert.ok(circle.length>3 && circle[2]===pen.width);
  b.add(12,0,.2,216); b.add(27,0,.2,232);
  const stroke = b.finish()!;
  assert.ok(stroke[2]===pen.width && stroke.at(-3)===27 && stroke.at(-1)===pen.width*.25);
  assert.ok(stroke.filter((_,i)=>i%3===1).some(y=>y>2), 'Сохранён обвод перед линией');
});
