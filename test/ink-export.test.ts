// Самопересечения D/F: только видимая краска при печати, все биты нажима при правке.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeImage,makeStroke} from '../src/core/types.ts';
import {strokeLoops} from '../src/core/shapes.ts';
import {decodeData,encodeData,encodeSvg,loopsToSvg,nativeSvgData} from '../src/files/codec.ts';

const sheet={grid:{enabled:false,step:30},view:{x:0,y:0,scale:1,rotSteps:0}};
const samples=Float32Array.from(Array.from({length:481},(_,i)=>{
  const a=i%48*Math.PI/24;
  return [150*Math.sin(a),60*Math.sin(2*a),6+4*Math.cos(a+.31*Math.floor(i/48))];
}).flat());
samples[0]=-0;
const pen={...makeStroke(8,3,200,170,samples,'#254a81'),brush:'round' as const};
const nib={...makeStroke(9,4,200,380,samples,'#8a354e'),brush:'round' as const,nibAngle:.51,nibAspect:.14};

test('пересечения ручки и пера убираются уже на уровне 0 SVG/PDF с учётом переменной ширины',async()=>{
  for(const o of [pen,nib]){
    const data={...sheet,objects:[o]};
    const raw=loopsToSvg(strokeLoops(o));
    assert.ok((await encodeSvg({...data,rasterOutput:true},false)).includes(raw),'PNG/JPG растеризуют исходный путь');
    for(const svgVersion of ['1.1','2.0'] as const){
      for(const exportOptions of [{quality:'maximum',editable:false} as const,
        {quality:'maximum',editable:false,grid:'paths',vectorMasks:true} as const]){
        const svg=await encodeSvg({...data,svgVersion,exportOptions},false);
        assert.ok(svg.length<raw.length*.55);
        assert.equal(svg.match(/<path /g)?.length,1);assert.doesNotMatch(svg,/<metadata|<image/);
      }
    }
    const editable=await encodeSvg(data);
    const restored=(await nativeSvgData(editable))!;
    assert.deepEqual(restored,data);
    assert.ok(await encodeSvg(restored,false)===await encodeSvg(data,false),'граница стабильна при повторной записи');
  }
});

test('запись повторных координат отдельно от нажима обратима до бита и ограничена размером документа',()=>{
  const data={...sheet,objects:[pen,nib]};
  const text=encodeData(data),raw=JSON.parse(text);
  assert.equal(raw.version,18);assert.ok(raw.objects.every((o:{ink:string;pts?:string})=>o.ink&&!o.pts));
  assert.ok(text.length<samples.byteLength);assert.deepEqual(decodeData(text),data);
  for(const count of [0,-5,2.5,raw.objects[0].samples-1,raw.objects[0].samples+1,1e12]){
    const corrupt=structuredClone(raw);corrupt.objects[0].samples=count;
    assert.throws(()=>decodeData(JSON.stringify(corrupt)));
  }
  const bad=structuredClone(raw);bad.objects[0].ink='?';assert.throws(()=>decodeData(JSON.stringify(bad)));
  const legacy=structuredClone(raw);legacy.version=13;
  for(const o of legacy.objects){delete o.ink;delete o.samples;o.pts=Buffer.from(samples.buffer).toString('base64');}
  assert.deepEqual(decodeData(JSON.stringify(legacy)),data);
  const image=makeImage(10,5,0,0,3,7,'data:image/png;base64,Zm9v');
  const mixed={...sheet,objects:[nib,image,{...image,id:11}]};
  assert.deepEqual(decodeData(encodeData(mixed)),mixed,'ссылки на картинки сохраняют версию кодировки пера');
  const simple={...makeStroke(3,1,1,1,Float32Array.of(0,0,.7,50,5,4,110,12,.5),'#246'),brush:'round' as const};
  assert.match(encodeData({...sheet,objects:[simple]}),/"pts":"/);
});
