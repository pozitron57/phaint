// Проверки того же WASM, который работает после отрыва пера в браузере и Electron.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import init from 'pathkit-wasm';
import { applyCut, canCutVector, cutVector } from '../src/core/vector-erase.ts';
import { erasureMask } from '../src/core/erasures.ts';
import { Doc } from '../src/core/doc.ts';
import { History } from '../src/core/history.ts';
import { matBBox, matInvert } from '../src/core/geom.ts';
import { objectMatrix, transformObject } from '../src/core/transform.ts';
import type { VectorObj } from '../src/core/types.ts';
import { encodeSvg, nativeSvgData } from '../src/files/codec.ts';

const kit=await init({wasmBinary:readFileSync(new URL('../node_modules/pathkit-wasm/bin/pathkit.wasm',import.meta.url))});
const bounds={minX:0,minY:0,maxX:100,maxY:100},identity={a:1,b:0,c:0,d:1,e:0,f:0};
const square:VectorObj={kind:'vector',id:1,z:5,ox:0,oy:0,matrix:identity,bounds,bbox:bounds,
  d:'M0 0h100v100H0Z',fill:'#315ca8',stroke:'none',strokeWidth:0,fillRule:'nonzero',
  linecap:'round',linejoin:'round',opacity:.8,groups:['a','b'],multiply:true};
const erase=(o:VectorObj,...erasures:number[][])=>cutVector(kit,{...o,erasures});
const clipped=(o:VectorObj,...erasures:number[][])=>{
  const cut=erase(o,...erasures);assert.equal(typeof cut,'object',String(cut));
  const result=applyCut({...o,erasures},cut)!;
  assert.equal(result.erasures,undefined);
  return result;
};
const dot=(x:number,y:number,r=1)=>[x,y,x,y,r];

test('векторный ластик: удаление по реальной краске, отверстия обоих правил заливки, промах',()=>{
  const diagonal={...square,d:'M0 0L100 100L99 100L0 1Z'};
  assert.equal(erase(diagonal,[0,0,100,100,3]),'empty');
  assert.equal(erase(diagonal,dot(90,5,12)),'miss');
  const hole={...square,d:square.d+'M20 20H80V80H20Z'};
  assert.equal(erase({...hole,fillRule:'evenodd'},dot(50,50)),'miss');
  assert.equal(erase({...hole,d:square.d+'M20 20V80H80V20Z'},dot(50,50)),'miss');
  const tapped=clipped(hole,dot(50,50,5));
  assert.equal(erase(tapped,dot(50,50,4)),'miss');
  assert.notEqual(erase(tapped,dot(57,50)),'miss');
  assert.ok(tapped.d.includes('C')&&tapped.d.length<600);
});

test('векторный ластик: быстрый проход, повтор вдоль следа, смена матрицы и радиуса',()=>{
  const cut=clipped(square,[-5,25,105,25,5],[105,25,-5,25,5],[-5,25,105,25,5,-1,0,0,1,100,0],dot(50,70,10));
  for(const x of [1,20,50,99])assert.equal(erase(cut,dot(x,25)),'miss');
  assert.equal(erase(cut,dot(50,70)),'miss');
  assert.equal(typeof erase(cut,dot(50,58)),'object');
  assert.equal(cut.opacity,square.opacity);assert.equal(cut.groups,square.groups);
  assert.equal(cut.id,1);assert.equal(cut.z,5);assert.equal(cut.multiply,true);
  assert.equal(erase(cut,dot(50,50,80)),'empty');
});

test('векторный ластик: самопересечения и тесные развороты не возвращают краску',()=>{
  const points=Array.from({length:301},(_,i)=>[50+32*Math.sin(i/30),50+27*Math.sin(i/15)]);
  const marks=points.slice(1).map((p,i)=>[...points[i],...p,9]);
  const cut=clipped(square,...marks);
  for(let i=0;i<points.length;i+=15){
    const [x,y]=points[i];
    assert.equal(erase(cut,dot(x,y,7)),'miss');
  }
  assert.equal(typeof erase(cut,dot(4,4)),'object');
  assert.ok(cut.d.length<JSON.stringify(marks).length);
});

test('векторный ластик: далеко от начала холста, поворот с отражением, новые локальная и мировая рамки',()=>{
  const far=1e9;
  const o={...square,ox:far,oy:-far,matrix:{a:0,b:2,c:3,d:0,e:4,f:-5}};
  const m=matInvert(objectMatrix(o));
  const result=clipped(o,[far-10,-far-5,far+320,-far-5,16,m.a,m.b,m.c,m.d,m.e,m.f]);
  assert.ok(Math.abs(result.bounds.minX-8)<.001);
  assert.deepEqual(result.bbox,matBBox(objectMatrix(o),result.bounds));
  assert.equal(result.bbox.minY,-far+11);
  const clip=[{x:0,y:0},{x:20,y:0},{x:20,y:100},{x:0,y:100}];
  assert.equal(erase({...square,clip},[10,0,10,100,12]),'empty');
  assert.equal(erase({...square,clip},dot(50,50,2)),'miss');
});

test('векторный ластик: обводка становится заливкой, старые маски, кубические кривые, SVG без маски',async()=>{
  const line={...square,fill:'none',stroke:'#c9514e',strokeWidth:10,d:'M0 50H100'};
  const cut=clipped(line,[40,0,40,100,4]);
  assert.equal(cut.stroke,'none');assert.equal(cut.fill,line.stroke);
  assert.equal(cut.bounds.minX,-5);assert.equal(cut.bounds.maxY,55);
  assert.equal(erase(cut,dot(40,50)),'miss');
  const curved=clipped({...square,d:'M0 0C0 90 85 10 100 100H0Z'},dot(25,75,6),[50,0,50,100,2,1,0,0,1,1,0]);
  assert.match(curved.d,/C/);
  const text=await encodeSvg({objects:[cut,{...curved,id:2}],grid:{enabled:false,step:30},view:{x:0,y:0,scale:1,rotSteps:0}});
  assert.doesNotMatch(text,/<mask\b/);
  const decoded=await nativeSvgData(text);assert.ok(decoded);
  assert.deepEqual(decoded.objects,[cut,{...curved,id:2}]);
});

test('векторный ластик: два слоя краски удаляются целиком или сохраняют их оформление под маской',()=>{
  const mixed={...square,stroke:'#000',strokeWidth:12};
  assert.equal(erase(mixed,dot(50,50,100)),'empty');
  assert.equal(erase(mixed,dot(50,50,72)),'mask');
  assert.equal(erase(mixed,dot(120,50,8)),'miss');
});

test('векторный ластик: собственные фигуры, фон и ошибка разбора сохраняют маску',()=>{
  for(const o of [{...square,background:true},{...square,native:true}]){
    assert.equal(canCutVector(o),false);assert.equal(erase(o,dot(50,50,100)),'mask');
  }
  const bad={...square,d:'broken',erasures:[dot(50,50)]};
  assert.equal(applyCut(bad,cutVector(kit,bad)),bad);
});

test('фоновая правка сохраняет перенос и цвет в документе, Undo и Redo, обновляет индекс',()=>{
  const doc=new Doc(),history=new History(doc),group={};doc.replace([square]);
  const masked={...square,erasures:[[-10,0,110,0,25]]};
  history.commit({removed:[square],added:[masked]},group);const after=history.state;
  const moved=transformObject({...masked,fill:'#fff'},{...identity,e:17,f:8},true);
  history.commit({removed:[masked],added:[moved]});
  const state=history.state,cut=cutVector(kit,masked);
  history.refineGroup(group,after,new Map([[1,o=>o.kind==='vector'&&o.erasures===masked.erasures?applyCut(o,cut):o]]));
  const current=doc.get(1);assert.ok(current?.kind==='vector');
  assert.equal(current.oy,8);assert.equal(current.fill,'#fff');assert.equal(current.erasures,undefined);
  assert.equal(history.state,state);assert.equal(doc.query({minX:20,minY:10,maxX:60,maxY:30}).length,0);
  assert.ok(history.undo());const first=doc.get(1);
  assert.ok(first?.kind==='vector'&&first.fill===square.fill&&!first.erasures&&first.bounds.minY===25);
  assert.ok(history.undo());assert.equal(doc.get(1),square);
  assert.ok(history.redo());assert.equal(doc.get(1),first);assert.ok(history.redo());assert.equal(doc.get(1),current);
  history.clear();assert.equal(history.bytes,0);
});

test('векторный ластик сохраняет непрерывный проход через границы блоков в Worker',()=>{
  const marks=Array.from({length:120},(_,i)=>[i-10,50,i-9,50,5,1,0,0,1,0,0]);
  const result=cutVector(kit,structuredClone({...square,erasures:erasureMask(marks)}));
  assert.equal(typeof result,'object');
  assert.deepEqual(result,erase(square,...marks));
});
