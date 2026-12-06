// Система координат: отдельные пути осей, ортогональность и редактируемый SVG.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrowHeads, coordinateAxes, dashedPoints, rebuildShape, shapeData, shapePoints, strokeLoops } from '../src/core/shapes.ts';
import { pvAxes } from '../src/core/pv.ts';
import { makeStroke } from '../src/core/types.ts';
import { transformObject, rotation } from '../src/core/transform.ts';
import { decodeData, encodeData, encodeSvg, nativeSvgData } from '../src/files/codec.ts';
import { selectionMoveAnchor } from '../src/view/move-anchor.ts';

test('координаты: два наконечника, общий ноль, пустота между осями во всех четвертях',()=>{
  for(const length of [-240,240])for(const height of [-180,180])for(const headType of ['open','filled'] as const){
    const shape={...shapeData('coordinates'),length,height,headType,both:true};
    const o=rebuildShape({...makeStroke(1,1,40,50,shapePoints(shape,4),'#315ca8'),shape});
    assert.deepEqual([...o.pts],[0,0,4,length,0,4,0,height,4]);
    const heads=arrowHeads(o);assert.equal(heads.length,2,'у нуля нет лишних головок');
    assert.deepEqual(heads.map(h=>[h[3],h[4]]),[[length,0],[0,height]]);
    for(const loop of strokeLoops(o))for(let i=0;i<loop.length;i+=2){
      assert.ok(Number.isFinite(loop[i])&&Number.isFinite(loop[i+1]));
      assert.ok(Math.min(Math.abs(loop[i]),Math.abs(loop[i+1]))<10,'весь контур в узких полосах вдоль осей, без диагонали');
      assert.ok(loop[i]+o.ox>=o.bbox.minX&&loop[i]+o.ox<=o.bbox.maxX);
      assert.ok(loop[i+1]+o.oy>=o.bbox.minY&&loop[i+1]+o.oy<=o.bbox.maxY);
    }
  }
});

test('координаты: продолжения противоположны стрелкам и сохраняют ноль и размер головок',()=>{
  for(const length of [-24,24])for(const height of [-15,15])for(const headType of ['filled','open'] as const){
    const shape={...shapeData('coordinates'),length,height,headType};
    const original=rebuildShape({...makeStroke(1,1,40,50,shapePoints(shape,4),'#315ca8'),shape});
    const negativeAxes={x:160,y:120},x=-Math.sign(length)*160,y=-Math.sign(height)*120;
    const o=rebuildShape(original,{...shape,negativeAxes});
    assert.deepEqual([...o.pts],[...original.pts,x,0,4,0,y,4]);
    assert.deepEqual(arrowHeads(o),arrowHeads(original));
    assert.deepEqual(coordinateAxes(o).map(a=>a.shape?.kind),['arrow','arrow','line','line']);
    assert.deepEqual(pvAxes(o),{...pvAxes(original),negativeWidth:160,negativeHeight:120});
    for(const end of [{x:o.ox+x,y:o.oy},{x:o.ox,y:o.oy+y}]){
      assert.deepEqual(selectionMoveAnchor([o],end),end);
      assert.ok(end.x>=o.bbox.minX&&end.x<=o.bbox.maxX&&end.y>=o.bbox.minY&&end.y<=o.bbox.maxY);
    }
    for(const loop of strokeLoops(o))for(let i=0;i<loop.length;i+=2){
      assert.ok(Math.min(Math.abs(loop[i]),Math.abs(loop[i+1]))<10,'между концами нет диагонали');
    }
  }
});

test('координаты: одна полуось продолжает рисунок штрихов через ноль, версия SVG зависит от наличия продолжений',()=>{
  const shape={...shapeData('coordinates'),length:120,height:-60};
  const original=rebuildShape({...makeStroke(1,1,0,0,shapePoints(shape,3),'#315ca8'),shape,dash:{length:12,gap:6,round:false,offset:4}});
  const data={objects:[original],grid:{enabled:true,step:24},view:{x:0,y:0,scale:1,rotSteps:0}};
  assert.equal(JSON.parse(encodeData(data)).version,2);
  const o=rebuildShape(original,{...shape,negativeAxes:{x:0,y:30}});
  const rays=coordinateAxes(o);
  assert.equal(rays.length,3);
  assert.deepEqual(dashedPoints(rays[2].pts,rays[2].dash).map(p=>[p[1],p[4]]),[[0,4],[10,22],[28,30]]);
  const raw=JSON.parse(encodeData({...data,objects:[o]}));
  assert.equal(raw.version,15);
  assert.deepEqual(decodeData(JSON.stringify(raw)).objects,[o]);
  for(const invalid of [{x:-1,y:0},{y:30},{x:12,y:null}]){
    raw.objects[0].shape.negativeAxes=invalid;
    assert.throws(()=>decodeData(JSON.stringify(raw)));
  }
  raw.objects[0].shape={...shape,kind:'arrow',negativeAxes:{x:5,y:10}};
  assert.throws(()=>decodeData(JSON.stringify(raw)));
});

test('координаты: поворот, растяжение и отражение сохраняют угол 90° и параметры в SVG',async()=>{
  const shape={...shapeData('coordinates'),length:320,height:-200,negativeAxes:{x:160,y:50},headType:'filled' as const};
  const original=rebuildShape({...makeStroke(1,1,140,260,shapePoints(shape,5),'#79ad65'),shape,dash:{length:20,gap:15,round:true}});
  let o=transformObject(original,rotation({x:140,y:260},Math.PI/5),true);
  o=transformObject(o,{a:-2,b:0,c:0,d:.7,e:100,f:-40},true);
  assert.equal(o.kind,'stroke');if(o.kind!=='stroke')return;
  const p=o.pts,ax=p[3]-p[0],ay=p[4]-p[1],bx=p[6]-p[0],by=p[7]-p[1];
  assert.ok(Math.abs((ax*bx+ay*by)/(Math.hypot(ax,ay)*Math.hypot(bx,by)))<1e-7);
  assert.equal(p[2],5);assert.equal(o.shape?.length,320);assert.equal(o.shape?.height,-200);
  assert.equal(p[9],-ax/2);assert.equal(p[10],-ay/2);
  assert.equal(p[12],-bx/4);assert.equal(p[13],-by/4);
  const axes=pvAxes(o)!;
  assert.ok(Math.abs(axes.negativeWidth-axes.width/2)<1e-8&&Math.abs(axes.negativeHeight-axes.height/4)<1e-8);
  const data={objects:[o],grid:{enabled:false,step:24},view:{x:0,y:0,scale:1,rotSteps:0}};
  assert.deepEqual(await nativeSvgData(await encodeSvg(data)),data);
});

test('координаты: нулевая или короткая ось не создаёт неверных координат и огромных головок',()=>{
  for(const length of [0,.01,2])for(const height of [0,-.01,-2]){
    const shape={...shapeData('coordinates'),length,height,headType:'filled' as const};
    const o=rebuildShape({...makeStroke(1,1,0,0,shapePoints(shape,8),'#315ca8'),shape});
    assert.ok(Object.values(o.bbox).every(Number.isFinite));
    for(const loop of strokeLoops(o))assert.ok(loop.every(Number.isFinite));
    for(const h of arrowHeads(o))assert.ok(Math.hypot(h[3]-(h[0]+h[6])/2,h[4]-(h[1]+h[7])/2)<=2*.65+.001);
  }
});
