// Длинные маски. Одинаковые отсчёты и их порядок при редактировании, отрисовке и записи.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { App } from '../src/app.ts';
import { Doc } from '../src/core/doc.ts';
import { History } from '../src/core/history.ts';
import { makeImage, makeSvg } from '../src/core/types.ts';
import { maskDamage } from '../src/core/mask-damage.ts';
import { appendErasure, erasureMask, flatErasures, forEachErasure, MAX_ERASURES } from '../src/core/erasures.ts';
import { EraserTool } from '../src/tools/eraser.ts';
import { encodeData, decodeData, encodeSvg, nativeSvgData, phaintManifest } from '../src/files/codec.ts';
import { encodePhaint, decodePhaint } from '../src/files/phaint.ts';
import { recognitionErasures } from '../src/files/image-text.ts';

const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==';
const image=makeImage(1,1,0,0,800,600,png);
const page={...makeSvg(2,2,0,0,800,600,'<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" version="1.1"><rect width="800" height="600"/></svg>'),
  pdfPage:{index:0,transform:{a:1,b:0,c:0,d:-1,e:0,f:600}}};

test('длинный проход ластика по картинке и PDF сохраняет один шаг, точные рамки, Redo и бюджет при Esc',()=>{
  const doc=new Doc(),history=new History(doc,100000);
  doc.replace([image,page]);
  const eraser=new EraserTool({doc,history,settings:{eraser:{width:24,original:true}},renderer:{settle(){}},
    view:{toWorld:(x:number,y:number)=>({x,y})},vectorEraser:{finish(h:History,g:object){h.endGroup(g);}}} as unknown as App);
  const samples=Array.from({length:4000},(_,t)=>({x:t/5,y:300+230*Math.sin(.017*t),pressure:.5,t}));
  doc.onChange(change=>assert.ok(change.damage,'изменение только маски не сбрасывает всю картинку'));
  eraser.begin(samples[0]);eraser.move(samples.slice(1,80));eraser.end();
  const first=doc.get(1)!,bytes=history.bytes;
  assert.equal(first.erasures?.length,80);
  assert.ok(bytes<history.maxBytes&&history.undo());assert.equal(doc.get(1),image);
  eraser.begin(samples[0]);eraser.move(samples.slice(1));assert.ok(history.bytes>history.maxBytes);
  eraser.cancel();assert.equal(history.bytes,bytes);assert.equal(doc.get(2),page);
  assert.ok(history.redo());assert.equal(doc.get(1),first);
  eraser.begin(samples[80]);eraser.move(samples.slice(81,160));eraser.end();
  const second=doc.get(1)!;
  assert.equal(second.erasures?.length,160);assert.equal(first.erasures?.length,80);
  assert.ok(first.erasures&&'blocks' in first.erasures&&second.erasures&&'blocks' in second.erasures);
  assert.equal(first.erasures.blocks[0],second.erasures.blocks[0],'завершённый блок остаётся общим');
  assert.ok(history.bytes<2*bytes+2000);
  assert.ok(history.undo());assert.equal(doc.get(1),first);
  assert.ok(history.undo());assert.equal(doc.get(2),page);assert.ok(!history.canUndo);
  assert.ok(history.redo()&&history.redo());assert.equal(doc.get(1),second);
  history.clear();assert.equal(history.bytes,0);
});

test('рамка учитывает только новые отпечатки, в том числе на границе блоков',()=>{
  let current={...image,erasures:erasureMask([[0,0,0,1,2]])};
  const moved={...image,matrix:{a:0,b:2,c:-3,d:0,e:1000,f:2000}};
  for(let i=1;i<=200;i++){
    const next={...current,erasures:appendErasure(current.erasures,[i,20,i+1,23,4])};
    const a={...moved,erasures:current.erasures},b={...moved,erasures:next.erasures};
    const box={minX:919,maxX:952,minY:2000+2*(i-4),maxY:2000+2*(i+5)};
    assert.deepEqual(maskDamage([a],[b]),box);assert.deepEqual(maskDamage([b],[a]),box);
    current=next;
  }
  const changed=flatErasures(current.erasures).slice(0,-1);
  changed[0]=[0,0,800,600,80];
  assert.equal(maskDamage([current],[{...image,erasures:erasureMask(changed)}]),undefined);
});

test('пространственный отсев учитывает поворот, отражение и старые локальные следы',()=>{
  const far=Array.from({length:128},(_,i)=>[500,i,505,i+1,5]);
  // Матрица отпечатка переносит далёкую капсулу к локальному началу.
  const near=[450,300,455,305,5,0,-1,-1,0,300,450],old=[1,1,5,10,2];
  const marks=[...far,near,...far,old,...far];
  const mask=structuredClone(erasureMask(marks));
  const seen:Array<readonly number[]>=[];
  forEachErasure(mask,mark=>seen.push(mark),{minX:-2,minY:-2,maxX:2,maxY:2});
  assert.ok(seen.length<marks.length/3);
  assert.deepEqual(seen.filter(m=>m[0]!==500),[near,old]);
  assert.deepEqual(flatErasures(mask),marks);
});

test('длинная маска записывается так же, как плоская, для .phaint, SVG, печати, резервной копии и OCR',async()=>{
  const marks=Array.from({length:98},(_,i)=>i<48?[i,10,i+1,10,3]:[i,100,i+1,100,5,0,-1,1,0,-2,160]);
  const erasures=erasureMask(marks);
  const data={grid:{step:24,enabled:false},view:{x:0,y:0,scale:1,rotSteps:0},pdf:{data:btoa('%PDF-1.6\nabc'),name:'урок.pdf'},
    objects:[{...image,erasures},{...page,erasures}]};
  const plain={...data,objects:data.objects.map(o=>({...o,erasures:marks}))};
  const raw=encodeData(data);
  assert.equal(raw,encodeData(plain));
  assert.deepEqual(decodeData(raw),data);
  const invalid=JSON.parse(raw);invalid.objects[0].erasures=erasures;
  assert.throws(()=>decodeData(JSON.stringify(invalid)),'файл не может задать собственные границы блоков');
  const bytes=await encodePhaint(data);
  assert.deepEqual(bytes,await encodePhaint(plain));
  assert.deepEqual(await decodePhaint(bytes),data);
  const svg=await encodeSvg(data);
  assert.equal(svg,await encodeSvg(plain));assert.deepEqual(await nativeSvgData(svg),data);
  const exportOptions={quality:'maximum' as const,editable:false,vectorMasks:true};
  assert.equal(await encodeSvg({...data,exportOptions},false),await encodeSvg({...plain,exportOptions},false));
  const expected=marks.flatMap(([x,y,u,v,r,a=1,b=0,c=0,d=1,e=0,f=0])=>[x,y,u,v,r,a/800,b/600,c/800,d/600,e/800,f/600]);
  assert.deepEqual(recognitionErasures({...image,erasures}),Float64Array.from(expected));
});

test('маска у предела остаётся читаемой, остальные объекты стираются тем же проходом',async()=>{
  const doc=new Doc(),history=new History(doc);
  const mark=[1,1,1,1,10],full={...image,erasures:erasureMask(Array(MAX_ERASURES).fill(mark))};
  doc.replace([full,page]);
  let notices=0;
  const eraser=new EraserTool({doc,history,settings:{eraser:{width:24,original:true}},renderer:{settle(){}},
    hud:{toast(){notices++;}},view:{toWorld:(x:number,y:number)=>({x,y})},
    vectorEraser:{finish(h:History,g:object){h.endGroup(g);}}} as unknown as App);
  eraser.begin({x:10,y:15,pressure:.5,t:0});
  eraser.move([{x:12,y:15,pressure:.5,t:1}]);eraser.end();
  assert.equal(notices,1);
  assert.equal(doc.get(image.id),full);
  assert.equal(doc.get(page.id)?.erasures?.length,2);
  assert.ok(history.undo());assert.equal(doc.get(page.id),page);
  const invalid={grid:{step:24,enabled:false},view:{x:0,y:0,scale:1,rotSteps:0},
    objects:[{...full,erasures:appendErasure(full.erasures,mark)}]};
  assert.doesNotThrow(()=>phaintManifest({...invalid,objects:[full]}));
  assert.throws(()=>encodeData(invalid));
  await assert.rejects(encodePhaint(invalid));
});

test('секции маски сохраняют порядок и точные границы перерисовки при Undo и выборе',()=>{
  const length=3*2048+7;
  const marks=Array.from({length},(_,i)=>[i,10,i+1,20,2]);
  let mask=erasureMask([]);
  const snapshots=[];
  for(const [i,mark] of marks.entries()){
    if(i===2047||i===2048||i===2049||i===4096||i===4097)snapshots.push({...image,erasures:mask});
    mask=appendErasure(mask,mark);
  }
  const last={...image,erasures:mask};
  assert.ok('blocks' in mask);
  assert.equal(mask.sections.length,3);
  assert.deepEqual(mask,erasureMask(marks));
  assert.deepEqual(flatErasures(structuredClone(mask)),marks);
  for(const previous of snapshots){
    const n=previous.erasures.length;
    const expected={minX:n-2,minY:8,maxX:length+2,maxY:22};
    assert.deepEqual(maskDamage([last],[previous]),expected);
    assert.deepEqual(maskDamage([previous],[last]),expected);
    assert.ok('blocks' in previous.erasures);
    if(previous.erasures.sections.length)assert.equal(previous.erasures.sections[0],mask.sections[0]);
  }
  const seen:number[]=[];
  forEachErasure(mask,m=>seen.push(m[0]),{minX:2047,minY:10,maxX:2049,maxY:20});
  assert.ok(seen.length<100);
  assert.deepEqual(seen.filter(x=>x>=2044&&x<=2051),[2044,2045,2046,2047,2048,2049,2050,2051]);
});
