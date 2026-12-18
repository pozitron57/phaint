import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeStroke, type StrokeObj } from '../src/core/types.ts';
import { DEFAULT_ARROW_HEAD, identity, strokeLoops } from '../src/core/shapes.ts';
import { encodeSvg, loopsToSvg, nativeSvgData } from '../src/files/codec.ts';
import { inkOptions, type InkMode } from '../src/files/export-options.ts';
import { inkExporter, inkStrokeWidth } from '../src/files/ink-export.ts';
import { contourCurves } from '../src/files/contour-export.ts';
import { serializeSvg } from '../src/files/svg-export.ts';

const page={grid:{enabled:false,step:30},view:{x:0,y:0,scale:1,rotSteps:0}};
const stroke=(id:number,p:number[]):StrokeObj=>({...makeStroke(id,id,1.25,2.5,Float32Array.from(p),'#315ca8'),brush:'round'});
const writing=stroke(1,Array.from({length:80},(_,i)=>[i,10*Math.sin(i/9),.3+3*Math.sin(i/25)**2]).flat());
const options=(inkMode:InkMode,inkTolerance=.12)=>({quality:'maximum' as const,editable:true,inkMode,inkTolerance,inkWidth:4});
const geometry=(inkMode:InkMode,tol=.12)=>inkExporter(inkOptions(options(inkMode,tol)),1,loopsToSvg);

test('средняя ширина по длине не зависит от плотности отсчётов, смешанный режим сохраняет нажим и F',()=>{
  const varying=stroke(1,[0,0,1,1,0,3,10,0,3]),flat=stroke(2,[0,0,2,10,0,2]);
  const width=(o:StrokeObj,mode:InkMode)=>inkStrokeWidth(o,inkOptions(options(mode)));
  assert.equal(width(varying,'per-stroke'),2.9);
  assert.equal(width(flat,'mixed'),2);
  assert.equal(width(writing,'mixed'),undefined);
  assert.equal(width({...flat,nibAngle:0,nibAspect:.3},'mixed'),undefined);
  assert.equal(width({...flat,nibAngle:0},'uniform'),4);
  assert.equal(width(stroke(3,[0,0,.4]),'per-stroke'),Math.fround(.4));
  assert.equal(width(stroke(4,[0,0,1,0,0,3,0,0,2]),'per-stroke'),3);
});

test('микропетля на повороте ручки убирается только в экспортной копии с положительным допуском',()=>{
  const turn=stroke(1,Array.from({length:11},(_,i)=>[i,20*Math.sin(i/5),.3+3*Math.sin(i/25)**2]).flat());
  const original=turn.pts.slice(),loops=strokeLoops(turn);
  assert.equal(contourCurves(loops,.12,turn.pts,false,0,true).length,2);
  assert.equal(geometry('pressure')(turn).d.match(/M/g)?.length,1);
  const exact=geometry('pressure',0)(turn);
  assert.equal(exact.d,loopsToSvg(loops,4,exact.units));
  assert.deepEqual(turn.pts,original);
});

test('допуск 2 px сокращает контур и ось тонкого штриха по сравнению с 0,5 px',()=>{
  const coordinates=(path:string)=>path.match(/-?\d+(?:\.\d+)?/g)!.length;
  for(const mode of ['pressure','per-stroke','uniform'] as const){
    const previous=geometry(mode,.5)(writing),coarse=geometry(mode,2)(writing);
    assert.ok(coarse.d.length<previous.d.length,mode);
    assert.ok(coordinates(coarse.d)<coordinates(previous.d),mode);
    assert.equal(coarse.width,previous.width);
  }
});

test('выбор геометрии влияет только на видимые пути, исходный нажим в metadata сохраняется во всех режимах',async()=>{
  const data={...page,objects:[writing]},before=await encodeSvg(data);
  const original=geometry('pressure',0)(writing);
  assert.equal(original.d,loopsToSvg(strokeLoops(writing),4,original.units));
  const compact=geometry('pressure')(writing);
  assert.match(compact.d,/[cq]/);assert.ok(compact.d.length<original.d.length*.7);
  for(const mode of ['pressure','mixed','per-stroke','uniform'] as const){
    const doc={...data,exportOptions:options(mode)};
    const svg=await encodeSvg(doc),visual=(await serializeSvg(doc,false)).text;
    assert.deepEqual(await nativeSvgData(svg),data);
    assert.doesNotMatch(visual,/NaN|Infinity|<metadata/);
    if(mode==='pressure'||mode==='mixed'){
      assert.ok(visual.includes(compact.d));assert.doesNotMatch(visual,/stroke-width/);
    }else{
      assert.match(visual,/stroke-linecap="round" stroke-linejoin="round"/);
      assert.match(visual,/<path[^>]+d="M[^"Z]+"/);
    }
  }
  assert.equal(await encodeSvg(data),before);
});

test('общая шкала сжатия не смещает рукописный текст, группу закрывают на границе группы документа',async()=>{
  const line=stroke(1,[0,0,2,10,0,2]);
  const objects=[line,{...line,id:2,z:2,groups:['b']},{...line,id:3,z:3,groups:['b']}];
  const svg=await encodeSvg({...page,objects,exportOptions:{...options('uniform'),compression:20}},false,0);
  assert.equal(svg.match(/stroke-width="128"/g)?.length,2);
  assert.equal(svg.match(/<path d="M40 80h320"\/>/g)?.length,3);
  assert.equal(svg.match(/<g[ >]/g)?.length,svg.match(/<\/g>/g)?.length);
  assert.equal(geometry('uniform',0)(line).d,'M0 0 10 0');
});

test('матрица, обрезка и след ластика остаются снаружи масштаба пути, в том числе в векторном режиме PDF',async()=>{
  const transformed={...stroke(1,[0,0,2,10,0,2]),opacity:.6,erasures:[[0,1,5,1,1]],
    clip:[{x:0,y:0},{x:8,y:0},{x:8,y:5}],matrix:{a:4,b:0,c:0,d:-4,e:1,f:1}};
  for(const vectorMasks of [false,true]){
    const svg=await encodeSvg({...page,objects:[transformed],exportOptions:{...options('uniform'),vectorMasks}},false,0);
    assert.match(svg,/opacity="0.6" transform="matrix\(4 0 0 -4 2.25 3.5\)"/);
    assert.match(svg,/clip-path="url\(#phaint-clip-1\)"/);
    assert.match(svg,vectorMasks?/clip-path="url\(#phaint-mask-1\)"/:/mask="url\(#phaint-mask-1\)"/);
    assert.match(svg,/stroke-width="512" transform="scale\(0.0078125\)" d="M0 0h1280"/);
  }
});

test('пунктир, точки и одиночное касание сохраняют отпечатки, а фигуры и маркер не меняют толщину',async()=>{
  const line=stroke(1,[0,0,1,20,0,2]),dot=stroke(2,[0,0,1]);
  for(const o of [dot,{...line,dash:{length:3,gap:5,round:false,offset:1}},{...line,dash:{length:1,gap:6,round:true,dots:true}}]){
    const before=o.pts.slice(),out=geometry('uniform',0)(o);
    const pts=o.pts.slice();for(let i=2;i<pts.length;i+=3)pts[i]=4;
    assert.equal(out.d,loopsToSvg(strokeLoops({...o,pts}),4,out.units));
    assert.deepEqual(o.pts,before);
    assert.match(geometry('uniform')(o).d,/^M.+Z$/);
  }
  const shape={kind:'line' as const,frame:identity(),length:20,height:0,bend:0,amplitude:0,period:1,cycles:1,both:false,...DEFAULT_ARROW_HEAD};
  const data={...page,objects:[{...line,shape},{...dot,marker:true}]};
  assert.equal(await encodeSvg({...data,exportOptions:options('uniform')},false),await encodeSvg(data,false));
});

test('длинная ось записывается целиком при превышении бюджета подбора',()=>{
  const long=stroke(1,Array.from({length:9000},(_,i)=>[i,0,2]).flat());
  const path=geometry('per-stroke')(long);
  assert.equal(path.width,2);assert.equal(path.units,1);
  assert.ok(path.d.endsWith(' 8999 0'));assert.equal(path.d.split(' ').length,18000);
});
