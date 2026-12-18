// Реальный SVGO: выбор меньшего файла, UTF-8, контуры и независимость рабочего SVG.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {optimizeSvg} from '../src/files/svg-optimize.ts';
import {serializeSvg} from '../src/files/svg-export.ts';
import {utf8Size} from '../src/files/file-stats.ts';
import {encodeData,nativeSvgData,type DocumentData} from '../src/files/codec.ts';
import {makeStroke,makeSvg,type VectorObj} from '../src/core/types.ts';
import {matBBox} from '../src/core/geom.ts';
import {parsePathData} from 'svgo/lib/path.js';

test('SVGO: размер сравнивается в UTF-8; увеличение, равенство и ошибка сохраняют вход',()=>{
  for(const text of ['abc','Привет','𝛾🙂','a\ud800b','\udc00','ё\ud800🙂'])assert.equal(utf8Size(text),new TextEncoder().encode(text).length);
  const grown=`<svg><text font-family='"x"'>a</text></svg>`,result=optimizeSvg(grown,3);
  assert.ok(result.processing!.after!>utf8Size(grown),'настоящий SVGO увеличивает этот SVG из-за экранирования кавычек');
  assert.equal(result.text,grown);assert.equal(result.processing!.used,false);
  assert.equal(optimizeSvg('<svg/>',3).processing!.used,false,'равный размер не заменяет оригинал');
  const broken='<svg><path></svg>',failed=optimizeSvg(broken,3);
  assert.equal(failed.text,broken);assert.equal(failed.processing!.after,null);assert.ok(failed.processing!.error);
});

test('SVGO: контуры остаются SVG, viewBox не теряется, статистика соответствует результату',()=>{
  const source='<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 120 80"><g transform="translate(0 0)"><path fill="#000000" d="M 0 0 L 20 0 L 20 20 L 0 20 Z"/></g><text x="30" y="40">Проверка 🙂</text></svg>';
  const result=optimizeSvg(source,4);
  assert.ok(result.processing!.used);assert.equal(result.processing!.before,utf8Size(source));assert.equal(result.processing!.after,utf8Size(result.text));
  assert.match(result.text,/viewBox="0 0 120 80"/);assert.match(result.text,/Проверка 🙂/);assert.doesNotMatch(result.text,/<metadata/);
});
test('SVGO: защищённые кривые не упрощаются и не округляются повторно',()=>{
  const d='M.000013 .000027C.000114 .000227 .000325 .000417 .000518 .000619L.001 0Z',matrix='matrix(.00123456789 0 0 .00123456789 30.000000123 50.000000321)';
  const source=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g transform="${matrix}"><path fill="#000000" d="${d}"/><path fill="#000000" d="M10.000012 0L11.000013 0 11.000013 1Z"/></g></svg>`;
  const result=optimizeSvg(source,0,true);
  assert.ok(result.text.includes(d)&&result.text.includes(matrix),'контрольные точки и матрица остаются точными');
  assert.ok(result.text.includes('10.000012')&&result.text.includes('11.000013'),'объединение путей тоже не округляет контуры');
  assert.ok(result.processing!.before>=new TextEncoder().encode(result.text).length);
});

test('SVGO сохраняет соседние одноцветные штрихи отдельными путями при любом профиле',()=>{
  const source='<svg xmlns="http://www.w3.org/2000/svg"><g fill="#315ca8"><path d="M10 10h20v5H10z"/><path d="M50 10h20v5H50z"/></g></svg>';
  for(const preserve of [false,true]){
    const result=optimizeSvg(source,3,preserve);
    assert.equal([...result.text.matchAll(/<path\b/g)].length,2);
  }
});

const page={grid:{enabled:false,step:30},view:{x:0,y:0,scale:1,rotSteps:0}};
function outline(id:number,d:string):VectorObj {
  const bounds={minX:0,minY:0,maxX:300,maxY:200};
  const matrix={a:3.9643154622057377,b:0,c:0,d:3.9643154622057377,e:119,f:645};
  return {kind:'vector',id,z:id,ox:0,oy:0,bounds,bbox:matBBox(matrix,bounds),d,matrix,
    fill:'none',stroke:'#000000',strokeWidth:2,linecap:'round',linejoin:'round',fillRule:'nonzero',opacity:1};
}

test('SVGO: соседние линии схемы делят оформление, сохраняют порядок, изгибы и отдельные пути',async()=>{
  const objects=Array.from({length:15},(_,i)=>outline(i+1,
    `M${100+i}.00000000000001 145.89999999999998L${100+i}.00000000000001 150.25L${110+i} 150.25`+
    `C${110+i}.125 150.25 ${110+i}.25 150.375 ${110+i}.25 150.5C${110+i}.25 150.625 ${110+i}.125 150.75 ${110+i} 150.75Z`));
  // Первая линия отличается. Штатный SVGO выносит общий стиль лишь для всей группы.
  objects[0]={...objects[0],linecap:'butt',stroke:'#cc0000'};
  for(const i of [1,2])objects[i]={...objects[i],opacity:.5};
  const data={...page,objects},untouched=encodeData(data);
  for(const compression of [0,1,14,20]){
    const options={quality:'maximum' as const,editable:false,compression};
    const before=await serializeSvg({...data,exportOptions:options},true);
    const {text,processing}=await serializeSvg({...data,exportOptions:{...options,svgo:true}},true);
    assert.equal(processing?.before,utf8Size(before.text));
    assert.equal(processing?.after,utf8Size(text));
    assert.ok(utf8Size(text)<utf8Size(before.text)*.4);
    assert.equal(text.match(/stroke-linecap="round"/g)?.length,1);
    assert.equal(text.match(/<path\b[^>]* opacity="0?\.5"/g)?.length,2,'прозрачность у каждой линии отдельно');
    const paths=[...text.matchAll(/ d="([^"]+)"/g)].map(m=>parsePathData(m[1]));
    assert.equal(paths.length,objects.length);
    if(compression>0){
      assert.ok(text.includes('matrix(3.9643154622057377 0 0 3.9643154622057377 119 645)'));
      for(const [i,path] of paths.entries()){
        assert.deepEqual(path[0].args,[100+i,145.9]);
        assert.deepEqual(path.map(p=>p.command.toUpperCase()),['M','V','H','C','S','Z']);
        assert.deepEqual(path[3].args,[.125,0,.25,.125,.25,.25]);
        assert.deepEqual(path[4].args,[-.125,.25,-.25,.25]);
      }
    }
  }
  assert.equal(encodeData(data),untouched);
  assert.deepEqual(await nativeSvgData((await serializeSvg(data,true)).text),data);
});

test('SVGO: точная запись затрагивает только импорт, сохраняет экспоненты, маски и чужие id',async()=>{
  const d='M100 100C100.15 100.0000008 100.25 100.5 100.75 100.875Z';
  const own='M30.000012 12.000012L31.000013 12.000012L31.000013 14.000012Z';
  const nested='M10.000012 0L11.000013 0L11.000013 1Z';
  const objects=[{...outline(1,d),erasures:[[12.12345,20,24.12345,20,3]]},
    {...outline(2,own),native:true},makeStroke(3,3,10,20,Float32Array.of(0,0,2,20,5,3,30,0,1),'#315ca6'),
    makeSvg(4,4,0,0,20,20,`<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><path id="phaint-1" d="${nested}"/></svg>`)];
  const data={...page,objects},options={quality:'compact' as const,editable:false,compression:14};
  const plain=await serializeSvg({...data,exportOptions:options},true);
  const compact=await serializeSvg({...data,exportOptions:{...options,svgo:true}},true);
  assert.match(plain.text,/id="phaint-1"/,'сохранён собственный id вложенного SVG');
  assert.doesNotMatch(plain.text,/id="phaint1-\d+"|<!--phaint-(asset|end)-/);
  assert.equal(compact.processing?.before,utf8Size(plain.text));
  assert.ok(compact.text.includes('M100 100c.15 8e-7 .25.5.75.875Z'));
  for(const [,path] of plain.text.matchAll(/ d="([^"]+)"/g)){
    if(path!==d)assert.ok(compact.text.includes(`d="${path}"`),path);
  }
  assert.ok(compact.text.includes(own)&&compact.text.includes(nested));
});

test('SVGO: экспорт исключает данные Phaint, обычное сохранение и отключение SVGO возвращают их',async()=>{
  const data:DocumentData={objects:[makeStroke(1,1,10,20,Float32Array.of(0,0,2,10,5,3,20,0,1),'#315ca6'),
    makeSvg(2,2,30,40,80,50,'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="50"><text x="10" y="20">Сила</text></svg>')],grid:{enabled:true,save:true,step:25},view:{x:0,y:0,scale:1,rotSteps:0}};
  const untouched=encodeData(data),options={quality:'maximum' as const,editable:true,svgo:true};
  const result=await serializeSvg({...data,exportOptions:options},true);
  assert.ok(result.processing);assert.doesNotMatch(result.text,/<metadata/);assert.equal(await nativeSvgData(result.text),null);
  assert.equal(encodeData(data),untouched,'экспорт не меняет объекты');
  for(const snapshot of [data,{...data,exportOptions:{...options,svgo:false}}]){
    const native=await serializeSvg(snapshot,true);assert.equal(native.processing,undefined);assert.deepEqual(await nativeSvgData(native.text),data);
  }
});
