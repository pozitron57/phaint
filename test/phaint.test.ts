// .phaint: независимая проверка формата, точные оси и общие двоичные вложения.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { deflateSync, inflateSync } from 'node:zlib';
import { makeImage, makeStroke, makeSvg } from '../src/core/types.ts';
import { identity, rebuildShape, shapeData } from '../src/core/shapes.ts';
import { decodeData, encodeData } from '../src/files/codec.ts';
import { encodePhaint, decodePhaint, type PhaintPngCodec } from '../src/files/phaint.ts';

const page={grid:{step:30,enabled:true,save:false},view:{x:50,y:-40,rotSteps:3,scale:.75},baseScale:1.25,whiteBackground:true};
const stroke=makeStroke(1,1,55.375,-31.25,Float32Array.of(9,-0,0,.7,1.3,-1.7,1.6,2.4,-3.8,.65).subarray(1),'#315ca8');
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==';
const image=makeImage(2,2,35,12,48,70,'data:image/png;base64,'+png);

test('.phaint: все тройки пера, маркера и фигуры переживают два сохранения побитно',async()=>{
  const marker={...stroke,id:2,z:2,marker:true,opacity:.35,erasures:[[0,2,12,5,4]]};
  const shape=rebuildShape({...stroke,id:3,z:3},{...shapeData('ellipse'),length:48,height:37});
  const long=Float32Array.from(Array.from({length:4099},(_,i)=>[Math.sin(i/15)*1e4,i/4,.5+i%13/20]).flat());
  const pen={...makeStroke(4,4,0,0,long,'#315ca8'),brush:'round' as const,nibAngle:.3,nibAspect:.24,groups:['урок','подпись']};
  const dot=makeStroke(5,5,0,0,Float32Array.of(0,-0,3),'#315ca8');
  const objects=[stroke,marker,shape,pen,dot],data={...page,objects};
  const copy=structuredClone(data),file=await encodePhaint(data);
  assert.deepEqual(data,copy,'запись не меняет живой документ');
  assert.equal(Buffer.from(file.subarray(0,8)).toString('hex'),'504841494e540100');
  assert.equal(new DataView(file.buffer).getUint32(12,true),objects.reduce((n,o)=>n+o.pts.length/3,0));
  const first=await decodePhaint(file);
  assert.deepEqual(first,data);
  const second=await decodePhaint(await encodePhaint(first));
  assert.deepEqual(second,data);
  assert.deepEqual(await decodePhaint(await encodePhaint({...page,objects:[]})),{...page,objects:[]});
});

test('.phaint: картинка хранится один раз, PDF, SVG, вектор и обрезка сохраняются',async()=>{
  const duplicate={...image,id:3,z:3,ox:80,matrix:identity(),clip:[{x:0,y:0},{x:20,y:0},{x:20,y:60},{x:0,y:60}]};
  const pdf={name:'задачи.pdf',data:btoa('%PDF-1.6\n%\x80\xff')};
  const svg={...makeSvg(4,4,0,0,140,110,'<svg><path d="M1 1L4 2"/></svg>'),pdfPage:{index:0,transform:identity()}};
  const vector={kind:'vector' as const,id:5,z:5,ox:0,oy:0,matrix:identity(),bounds:image.bbox,bbox:image.bbox,
    d:'M0 0L42 42Z',fill:'#315ca8',stroke:'none',strokeWidth:0,fillRule:'nonzero' as const,opacity:1,
    linecap:'round' as const,linejoin:'bevel' as const,multiply:true};
  const data=decodeData(encodeData({...page,pdf,objects:[stroke,image,duplicate,svg,vector]}));
  const file=Buffer.from(await encodePhaint(data));
  const packed=file.readUInt32LE(16),fields=inflateSync(file.subarray(20,20+packed)).subarray(0,file.readUInt32LE(8)).toString('utf8');
  assert.ok(!fields.includes('base64')&&!fields.includes(png)&&!fields.includes(pdf.data));
  assert.deepEqual(file.subarray(20+packed,-32),Buffer.concat([Buffer.from(png,'base64'),Buffer.from(pdf.data,'base64')]));
  const sliced=Buffer.concat([Buffer.alloc(7),file,Buffer.alloc(1)]).subarray(7,-1);
  assert.deepEqual(await decodePhaint(sliced),data);
  const paper={...page,pdfPaper:[{width:50,height:80,area:image.bbox}],objects:[stroke]};
  assert.deepEqual(await decodePhaint(await encodePhaint(paper)),paper);
});

test('.phaint: упаковка только для PNG и только при выигрыше, ошибки не меняют оригинал',async()=>{
  const data={...page,objects:[image,{...image,id:3,z:3},{...image,id:4,z:4,source:'data:image/jpeg;base64,AP/a'},
    {...image,id:5,z:5,source:'data:image/webp;base64,UkYB'}]};
  const plain=await encodePhaint(data);
  let calls=0;
  const codec:PhaintPngCodec={
    async pack(bytes){calls++;assert.equal(Buffer.from(bytes).toString('base64'),png);return new Uint8Array([42]);},
    async unpack(bytes,max){assert.equal(bytes.length,1);assert.equal(bytes[0],42);assert.equal(max,8*1024*1024);return Buffer.from(png,'base64');},
  };
  const packed=await encodePhaint(data,codec);
  assert.equal(calls,1);
  assert.ok(packed.length<plain.length);
  assert.deepEqual(await decodePhaint(packed,codec),data);
  await assert.rejects(decodePhaint(packed));
  await assert.rejects(decodePhaint(packed,{...codec,async unpack(){throw new Error();}}));
  for(const pack of [async()=>undefined,async()=>new Uint8Array(100),async()=>{throw new Error();}])
    assert.deepEqual(await encodePhaint(data,{...codec,pack}),plain);
});

// Сами строим файл v1 для проверки внутренней валидации даже при верной контрольной сумме.
function envelope(manifest:unknown,samples=0,payload=Buffer.alloc(0),assets=Buffer.alloc(0)):Buffer {
  const json=Buffer.from(JSON.stringify(manifest)),packed=deflateSync(Buffer.concat([json,payload]));
  const fields=Buffer.alloc(20);fields.write('PHAINT');fields.writeUInt16LE(1,6);
  fields.writeUInt32LE(json.length,8);fields.writeUInt32LE(samples,12);fields.writeUInt32LE(packed.length,16);
  const raw=Buffer.concat([fields,packed,assets]);
  return Buffer.concat([raw,createHash('sha256').update(raw).digest()]);
}

test('.phaint: повреждения заголовка, данных, вложения, суммы, усечение и лишний хвост отклоняются',async()=>{
  const file=await encodePhaint({...page,objects:[image,stroke]});
  for(const index of [0,6,9,13,16,20,file.length-33,file.length-1]){
    const damaged=file.slice();damaged[index]^=1;await assert.rejects(decodePhaint(damaged));
  }
  for(const length of [0,6,20,file.length-1])await assert.rejects(decodePhaint(file.subarray(0,length)));
  await assert.rejects(decodePhaint(Buffer.concat([file,Buffer.alloc(1)])));
});

test('.phaint: проверяются числа, размеры, ссылки и выход распаковки за пределы',async()=>{
  const empty={...page,version:17,objects:[]};
  assert.deepEqual(await decodePhaint(envelope(empty)),{...page,objects:[]});
  const one={...empty,objects:[{...stroke,pts:1}]};
  for(const bad of [
    envelope({...empty,version:1000}),envelope(null),envelope({...empty,objects:[null]}),
    envelope(empty,0xffffffff),envelope(empty,0,Buffer.alloc(50000)),envelope(empty,1,Buffer.alloc(12)),
    envelope(one,1,Buffer.alloc(11)),envelope(one,1,Buffer.alloc(12)), // нулевая ширина
    envelope({...empty,objects:[{...stroke,pts:1.25}]},1,Buffer.alloc(12)),
    envelope({...empty,objects:[{...image,imageRef:9,source:undefined}]}),
    envelope({...empty,objects:[{...image,source:{type:'png',size:5}}]},0,Buffer.alloc(0),Buffer.alloc(4)),
    envelope({...empty,objects:[{...image,source:{type:'exe',size:4}}]},0,Buffer.alloc(0),Buffer.alloc(4)),
    envelope(empty,0,Buffer.alloc(0),Buffer.alloc(1)),
  ])await assert.rejects(decodePhaint(bad));
});
