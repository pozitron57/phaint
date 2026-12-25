import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boxPolygon, withClipBounds } from '../src/core/clip.ts';
import { dashedPoints, strokeLoops, withShapeBounds } from '../src/core/shapes.ts';
import { transformObject } from '../src/core/transform.ts';
import { makeImage, makeStroke } from '../src/core/types.ts';
import { encodeSvg, exportSize, nativeSvgData } from '../src/files/codec.ts';
import { decodePhaint, encodePhaint } from '../src/files/phaint.ts';

const page={grid:{enabled:false,step:30},view:{x:431,y:388,scale:1,rotSteps:1}};
const corner={...makeStroke(1,1,431,388,Float32Array.of(0,1200,2, 0,0,2, 1200,0,2),'#193480'),brush:'round' as const};

test('рамка расширяется только со стороны изгибов и учитывает округление контура до Float32',()=>{
  const {minX,minY,maxX,maxY}=corner.bbox;
  assert.ok(minX<431-88&&minX>431-90&&minY<388-88&&minY>388-90);
  assert.equal(maxX,431+1200+2.2);
  assert.equal(maxY,388+1200+2.2);
  for(const step of [7.5,8,1200,500000])for(const brush of ['round',undefined] as const){
    const pts=Float32Array.of(0,0,.05, step,0,.05, step,step,.05);
    const stroke=withShapeBounds({...corner,pts,brush});
    const b=stroke.bbox;
    for(const loop of strokeLoops(stroke))for(let i=0;i<loop.length;i+=2){
      const x=stroke.ox+loop[i],y=stroke.oy+loop[i+1];
      assert.ok(x>=b.minX&&x<=b.maxX&&y>=b.minY&&y<=b.maxY);
    }
  }
});

test('пропуск прямых участков пунктира не сдвигает его концы на поворотах',()=>{
  const pts=Float32Array.of(0,1200,2, 0,0,3, 1200,0,2, 1200,5,4, 2100,5,1);
  for(const offset of [-10,0,10,30,40,90]){
    const dash={length:30,gap:10,offset,round:true};
    assert.deepEqual(dashedPoints(pts,dash,true),dashedPoints(pts,dash).filter(part=>part.length>=9));
  }
});

test('поля SVG вмещают весь изгиб ручки, включая поворот выделения и пунктир',async()=>{
  const flipped=transformObject(corner,{a:-1,b:0,c:0,d:-1,e:0,f:0},true);
  const dashed=withShapeBounds({...corner,dash:{length:200,gap:100,offset:100,round:true}});
  for(const stroke of [corner,flipped,dashed]){
    assert.ok(stroke.kind==='stroke');
    const data={...page,objects:[stroke]};
    const svg=await encodeSvg(data);
    const {x,y,width,height}=exportSize(data);
    assert.ok(svg.includes(`viewBox="${x} ${y} ${width} ${height}"`));
    for(const loop of strokeLoops(stroke))for(let i=0;i<loop.length;i+=2){
      const px:number=stroke.ox+loop[i],py:number=stroke.oy+loop[i+1];
      assert.ok(px>=x+12&&px<=x+width-12&&py>=y+12&&py<=y+height-12,'поле 12 px вокруг контура');
    }
    assert.deepEqual(await nativeSvgData(svg),data);
    assert.deepEqual(await decodePhaint(await encodePhaint(data)),data);
  }
});

test('перо F и отдельные точки не получают лишних полей при сохранении и открытии',async()=>{
  for(const style of [{nibAngle:.4,nibAspect:.24},{dash:{length:30,gap:30,round:true,dots:true}}]){
    const data={...page,objects:[withShapeBounds({...corner,...style})]};
    assert.deepEqual(exportSize(data),{x:416,y:373,width:1230,height:1230});
    assert.deepEqual(await nativeSvgData(await encodeSvg(data)),data);
    assert.deepEqual(await decodePhaint(await encodePhaint(data)),data);
  }
});

test('в обрезку попала только дуга между отсчётами, при открытии и экспорте видна именно она',async()=>{
  const clip=boxPolygon({minX:-84,minY:110,maxX:-60,maxY:170});
  const data={...page,objects:[withClipBounds({...corner,clip})]};
  const restored=await decodePhaint(await encodePhaint(data));
  assert.deepEqual(restored,data);
  assert.deepEqual(exportSize(restored),{x:335,y:486,width:48,height:84});
  const svg=await encodeSvg(restored,false);
  assert.match(svg,/viewBox="335 486 48 84"/);
  assert.match(svg,/<clipPath /);
});

test('поворот и объединение двух проходов маркера в SVG сохраняют местную и общую рамки дуги',async()=>{
  const pts=Float32Array.of(0,1200,12, 0,0,12, 1200,0,12, 0,0,12, 0,1200,12);
  const marker={...makeStroke(1,1,431,388,pts,'#193480'),marker:true,opacity:.4};
  const rotated=transformObject(marker,{a:0,b:1,c:-1,d:0,e:0,f:0},true);
  const data={...page,objects:[rotated]};
  const saved=(await nativeSvgData(await encodeSvg(data)))!;
  const [spot]=saved.objects;
  assert.ok(spot.kind==='vector'&&spot.marker);
  assert.ok(spot.bounds.minX<-80&&spot.bounds.minY<-80);
  assert.deepEqual(spot.bbox,rotated.bbox);
  assert.deepEqual(exportSize(saved),exportSize(data));
});

test('прежние поля короткого штриха с картинкой при экспорте с сеткой и без неё',async()=>{
  const pen={...makeStroke(1,1,20,40,Float32Array.of(0,8,1, 3,4,2, 6,0,1.5, 9,4,2, 12,8,1),'#193480'),brush:'round' as const};
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==';
  const image=makeImage(2,2,48,10,100,50,'data:image/png;base64,'+png);
  for(const save of [false,true]){
    const data={...page,grid:{enabled:true,step:30,save},objects:[pen,image]};
    const svg=await encodeSvg(data);
    assert.match(svg,save?/viewBox="0 -30 180 120"/:/viewBox="5 -2 155 74"/);
    assert.deepEqual(await nativeSvgData(svg),data);
  }
});
