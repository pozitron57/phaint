// Прямоугольник на холсте, в истории и в редактируемом SVG.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rebuildShape, shapeData, shapePoints, strokeLoops } from '../src/core/shapes.ts';
import { strokeIntersectsSweep } from '../src/core/hit.ts';
import { makeStroke } from '../src/core/types.ts';
import { transformObject, rotation } from '../src/core/transform.ts';
import { decodeData, encodeData, encodeSvg, nativeSvgData } from '../src/files/codec.ts';
import { selectionMoveAnchor } from '../src/view/move-anchor.ts';
import { mergeSettings } from '../src/core/settings.ts';

function rectangle(length:number,height:number,cornerRound=0,filled=false,width=6){
  const shape={...shapeData('rectangle'),length,height,cornerRound,filled};
  return rebuildShape({...makeStroke(1,1,0,0,shapePoints(shape,width),'#315ca8'),shape});
}

test('прямоугольник: заливка, скругление и опоры во всех направлениях',()=>{
  for(const x of [-1,1])for(const y of [-1,1])for(const filled of [false,true])for(const round of [0,.5,1]){
    const o=rectangle(160*x,80*y,round,filled);
    const hit=(a:number,b:number)=>strokeIntersectsSweep(o,{x:a*x,y:b*y},{x:a*x,y:b*y},.01);
    assert.equal(hit(80,40),filled);
    assert.equal(hit(0,0),round===0);
    assert.ok(hit(80,2.9)&&hit(80,-2.9)&&!hit(80,-3.1));
    assert.equal(strokeIntersectsSweep(o,{x:-200,y:40*y},{x:200,y:40*y},1),true);
    assert.deepEqual([...o.pts.slice(0,3)],[...o.pts.slice(-3)]);
    for(const a of [0,160*x])for(const b of [0,80*y]){
      const p={x:a,y:b};assert.deepEqual(selectionMoveAnchor([o],p),p);
    }
  }
});

test('прямоугольник: широкая линия, поворот, отражение, штриховые и точечные контуры',()=>{
  for(const round of [0,.5,1])for(const width of [3,60])for(const dash of [undefined,{length:18,gap:9,round:false},{length:3,gap:10,round:true,dots:true}]){
    const original=rectangle(120,45,round,false,width);
    const rotated=transformObject({...original,dash},rotation({x:0,y:0},Math.PI/4),true);
    const o=transformObject(rotated,{a:-1.2,b:0,c:0,d:.8,e:0,f:0},true);
    assert.ok(o.kind==='stroke'&&o.shape);
    const m=o.shape.frame;
    assert.ok(Math.abs(m.a*m.c+m.b*m.d)<1e-8);
    assert.equal(o.pts[2],width);
    for(const loop of strokeLoops(o))for(let i=0;i<loop.length;i+=2){
      assert.ok(loop[i]>=o.bbox.minX&&loop[i]<=o.bbox.maxX);
      assert.ok(loop[i+1]>=o.bbox.minY&&loop[i+1]<=o.bbox.maxY);
    }
    if(!dash)assert.equal(strokeLoops(o).length,width===60?1:2);
  }
});

test('прямоугольник: настройки и параметры SVG, отклонение повреждённых данных',async()=>{
  const settings=mergeSettings({rectangle:{width:7,cornerRound:2,filled:true}});
  assert.equal(settings.rectangle.cornerRound,1);
  assert.deepEqual(mergeSettings(settings).rectangle,settings.rectangle);
  const o=rectangle(-110,70,.45,true,7);
  const data={objects:[o],grid:{enabled:false,step:24},view:{x:0,y:0,scale:1,rotSteps:0}};
  assert.deepEqual(await nativeSvgData(await encodeSvg(data)),data);
  const raw=JSON.parse(encodeData(data));
  assert.equal(raw.version,17);
  assert.equal(raw.objects[0].width,o.pts[2]);
  for(const invalid of [{cornerRound:-1},{cornerRound:2},{filled:1},{length:0},{height:0}]){
    const bad=structuredClone(raw);Object.assign(bad.objects[0].shape,invalid);
    assert.throws(()=>decodeData(JSON.stringify(bad)));
  }
});
