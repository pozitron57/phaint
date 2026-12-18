// .phaint: независимая проверка формата, точные оси и общие двоичные вложения.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { deflateSync, inflateSync } from 'node:zlib';
import { makeImage, makeStroke, makeSvg } from '../src/core/types.ts';
import { identity, rebuildShape, shapeData } from '../src/core/shapes.ts';
import { decodeData, encodeData } from '../src/files/codec.ts';
import { encodePhaint, decodePhaint, type PhaintPngCodec } from '../src/files/phaint.ts';

const HEADER=24;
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
  assert.equal(Buffer.from(file.subarray(0,8)).toString('hex'),'504841494e540300');
  assert.equal(new DataView(file.buffer).getUint32(12,true),objects.reduce((n,o)=>n+o.pts.length/3,0));
  const first=await decodePhaint(file);
  assert.deepEqual(first,data);
  const second=await decodePhaint(await encodePhaint(first));
  assert.deepEqual(second,data);
  assert.deepEqual(await decodePhaint(await encodePhaint({...page,objects:[]})),{...page,objects:[]});
});

test('.phaint v3: отдельные группы для начал и концов, общие кисти, большие id и равный z',async()=>{
  const max=Number.MAX_SAFE_INTEGER-1;
  const objects=[1,4,2,3,5,6,9,1,2,17,257,4096].map((n,i)=>{
    const points=Float32Array.from(Array.from({length:n},(_,k)=>[k?-k/7:-0,Math.sin(i+k),.01+(k%9)/10]).flat());
    return {...makeStroke(i===1?max:100+i,i===2?max:7,i?i/10:-0,Math.PI,points,'#315ca8'),brush:'round' as const};
  });
  const data={...page,objects:[objects[0],image,...objects.slice(1)]};
  const bytes=Buffer.from(await encodePhaint(data));
  const reset=data.objects.map(o=>o.kind==='stroke'?{...o,dash:undefined,matrix:undefined}:o);
  assert.deepEqual(Buffer.from(await encodePhaint({...data,objects:reset})),bytes,'сброшенные параметры не мешают повторному использованию кисти');
  assert.equal(bytes.readUInt32LE(20),objects.length);
  const block=inflateSync(bytes.subarray(HEADER,HEADER+bytes.readUInt32LE(16)));
  const meta=JSON.parse(block.subarray(0,bytes.readUInt32LE(8)).toString());
  assert.deepEqual(meta.objects[0],{kind:'stroke',color:'#315ca8',brush:'round'});
  assert.equal(meta.objects[1].kind,'image');
  assert.deepEqual(meta.objects.slice(2),Array(objects.length-1).fill(0));
  const copy=await decodePhaint(bytes);
  assert.deepEqual(copy,data);
  assert.deepEqual(await decodePhaint(await encodePhaint(copy)),data);
});

test('.phaint v3: тысячи разных кистей и общие вложения не меняют порядок и свойства',async()=>{
  const strokes=Array.from({length:4100},(_,i)=>makeStroke(i+10,i,1,2,stroke.pts,'#'+i.toString(16).padStart(6,'0')));
  const copy={...image,id:3,z:2};
  const objects=[image,...strokes,copy,{...strokes.at(-1)!,id:4}];
  assert.deepEqual(await decodePhaint(await encodePhaint({...page,objects})),{...page,objects});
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
  const packed=file.readUInt32LE(16),fields=inflateSync(file.subarray(HEADER,HEADER+packed)).subarray(0,file.readUInt32LE(8)).toString('utf8');
  assert.ok(!fields.includes('base64')&&!fields.includes(png)&&!fields.includes(pdf.data));
  assert.deepEqual(file.subarray(HEADER+packed,-32),Buffer.concat([Buffer.from(png,'base64'),Buffer.from(pdf.data,'base64')]));
  const sliced=Buffer.concat([Buffer.alloc(7),file,Buffer.alloc(1)]).subarray(7,-1);
  assert.deepEqual(await decodePhaint(sliced),data);
  const paper={...page,pdfPaper:[{width:50,height:80,area:image.bbox}],objects:[stroke]};
  assert.deepEqual(await decodePhaint(await encodePhaint(paper)),paper);
});

test('.phaint v3: у подложек общая ссылка на PDF, обычная картинка с теми же пикселями независима',async()=>{
  const pdf={name:'задачи.pdf',data:btoa('%PDF-1.6\n%\x80\xff')};
  const background={...image,id:3,z:3,pdfPage:{index:2,transform:identity()},erasures:[[0,2,12,5,4]],
    clip:[{x:0,y:0},{x:20,y:0},{x:20,y:60},{x:0,y:60}]};
  const data=decodeData(encodeData({...page,pdf,objects:[background,image,{...background,id:4,z:4},{...image,id:5,z:5},stroke]}));
  const file=Buffer.from(await encodePhaint(data));
  assert.equal(file.readUInt16LE(6),3);
  assert.deepEqual(file.subarray(HEADER+file.readUInt32LE(16),-32),Buffer.concat([Buffer.from(png,'base64'),Buffer.from(pdf.data,'base64')]));
  const copy=await decodePhaint(file);
  assert.deepEqual(copy,{...data,objects:data.objects.map(o=>o.kind==='image'&&o.pdfPage?{...o,source:''}:o)});
  assert.deepEqual(Buffer.from(await encodePhaint(copy)),file);
  await assert.rejects(encodePhaint({...data,pdf:undefined}));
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

// Сами строим файл v3 для проверки внутренней валидации даже при верной контрольной сумме.
function envelope(manifest:unknown,samples=0,payload=Buffer.alloc(0),assets=Buffer.alloc(0),strokes=0):Buffer {
  const json=Buffer.from(JSON.stringify(manifest)),packed=deflateSync(Buffer.concat([json,payload]));
  const fields=Buffer.alloc(HEADER);fields.write('PHAINT');fields.writeUInt16LE(3,6);fields.writeUInt32LE(strokes,20);
  fields.writeUInt32LE(json.length,8);fields.writeUInt32LE(samples,12);fields.writeUInt32LE(packed.length,16);
  const raw=Buffer.concat([fields,packed,assets]);
  return Buffer.concat([raw,createHash('sha256').update(raw).digest()]);
}

test('.phaint: только v3 для пустого холста, рукописи и изображений, даже при верной сумме у v2',async()=>{
  for(const objects of [[],[stroke],[image],[stroke,image]]){
    const data={...page,objects},file=Buffer.from(await encodePhaint(data));
    assert.equal(file.readUInt16LE(6),3);
    assert.deepEqual(await decodePhaint(file),data);
    // В v2 без подложек PDF отличается только номер версии и контрольная сумма.
    file.writeUInt16LE(2,6);
    createHash('sha256').update(file.subarray(0,-32)).digest().copy(file,file.length-32);
    await assert.rejects(decodePhaint(file),/0\.8\.8/);
  }
});

test('.phaint: повреждения заголовка, данных, вложения, суммы, усечение и лишний хвост отклоняются',async()=>{
  const file=await encodePhaint({...page,objects:[image,stroke]});
  const legacy=file.slice();legacy[6]=1;
  await assert.rejects(decodePhaint(legacy),/0\.8\.5/);
  for(const index of [0,6,9,13,16,20,24,file.length-33,file.length-1]){
    const damaged=file.slice();damaged[index]^=1;await assert.rejects(decodePhaint(damaged));
  }
  for(const length of [0,6,20,file.length-1])await assert.rejects(decodePhaint(file.subarray(0,length)));
  await assert.rejects(decodePhaint(Buffer.concat([file,Buffer.alloc(1)])));
});

test('.phaint v3: проверка колонок, индексов кистей и размеров точек до их восстановления',async()=>{
  const brush={kind:'stroke',color:'#315ca8'},style={...page,version:17};
  // Все записи описывают точку (0, 0, 1). Для Float32(1) ZigZag даёт 0x7f000000.
  const build=(objects:unknown[],length=1,di=1,widthByte=0x7f)=>{
    const n=objects.length,b=Buffer.alloc(48*n),row=Buffer.alloc(36);
    row.writeDoubleLE(di);row.writeUInt32LE(length,32);
    for(let i=0;i<36;i++)b.fill(row[i],i*n,(i+1)*n);
    b.fill(widthByte,47*n);
    return envelope({...style,objects},n,b,Buffer.alloc(0),n);
  };
  const dots=[1,2,3].map(id=>makeStroke(id,0,0,0,Float32Array.of(0,0,1),'#315ca8'));
  assert.deepEqual(await decodePhaint(build([brush,0,0])),{...page,objects:dots});
  for(const bad of [
    build([brush],0),build([brush],0xffffffff),build([brush],1,.5),build([brush],1,NaN),build([brush],1,1,0),
    build([brush,1]),build([1,brush]),build([brush,-1]),build([brush,.5]),build([brush,0,1]),
    build([{...brush,groups:['a']},0]),build([{...brush,pts:1}]),build([brush,{...brush,ox:1}]),
    envelope({...style,objects:[brush]},1,Buffer.alloc(47),Buffer.alloc(0),1),
    envelope({...style,objects:[brush]},1,Buffer.alloc(49),Buffer.alloc(0),1),
    envelope({...style,objects:[]},1,Buffer.alloc(0),Buffer.alloc(0),500001),
  ])await assert.rejects(decodePhaint(bad));
});

test('.phaint: проверяются числа, размеры, ссылки и выход распаковки за пределы',async()=>{
  const empty={...page,version:17,objects:[]};
  assert.deepEqual(await decodePhaint(envelope(empty)),{...page,objects:[]});
  for(const bad of [
    envelope({...empty,version:1000}),envelope(null),envelope({...empty,objects:[null]}),
    envelope(empty,0xffffffff),envelope(empty,0,Buffer.alloc(50000)),envelope(empty,1,Buffer.alloc(12)),
    envelope({...empty,objects:[{...image,imageRef:9,source:undefined}]}),
    envelope({...empty,objects:[{...image,source:{type:'png',size:5}}]},0,Buffer.alloc(0),Buffer.alloc(4)),
    envelope({...empty,objects:[{...image,source:{type:'exe',size:4}}]},0,Buffer.alloc(0),Buffer.alloc(4)),
    envelope(empty,0,Buffer.alloc(0),Buffer.alloc(1)),
  ])await assert.rejects(decodePhaint(bad));
});
