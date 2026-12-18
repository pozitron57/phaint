// Проверенный wp1 живёт только между двумя снимками одного окна.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeImage } from '../src/core/types.ts';
import { base64 } from '../src/files/binary.ts';
import { decodePhaint, encodePhaint, type PhaintPngCodec } from '../src/files/phaint.ts';
import { cachedPhaintPng } from '../src/files/phaint-png.ts';

const page={grid:{step:30,enabled:true},view:{x:50,y:-40,rotSteps:3,scale:.75}};
const image=(id:number,png:Uint8Array)=>makeImage(id,id,35,12,48,70,'data:image/png;base64,'+base64(png));
const mock=(pack:PhaintPngCodec['pack']):PhaintPngCodec=>({
  pack,async unpack(){throw new Error('В этих проверках только запись');},
});

test('wp1: ключ учитывает все байты PNG, кэш не зависит от объекта и не держит удалённые картинки',async()=>{
  let calls=0;
  const codec=mock(async bytes=>{calls++;return Uint8Array.of(bytes[0],bytes.at(-1)!);});
  const input=new Uint8Array(8300).fill(17).subarray(3,-1);
  const a=image(1,input),b=image(2,input);
  const first=cachedPhaintPng(new Map(),codec);
  const data={...page,objects:[a,b]};
  const file=await encodePhaint(data,first);
  assert.equal(first.cache.size,1);
  const second=cachedPhaintPng(structuredClone(first.cache),codec);
  assert.deepEqual(await encodePhaint(data,second),file);
  const changed=input.slice();changed[changed.length-1]++;
  const third=cachedPhaintPng(structuredClone(second.cache),codec);
  await encodePhaint({...page,objects:[image(1,changed),image(3,input)]},third);
  assert.equal(calls,2,'прежний id с новыми байтами даёт промах, новый id со старыми — попадание');
  assert.equal(third.cache.size,2);
  const fourth=cachedPhaintPng(third.cache,codec);
  const hit=await fourth.pack(input);
  assert.deepEqual(hit,Uint8Array.of(17,17));
  hit!.fill(0);
  assert.equal(fourth.cache.size,1);
  const fifth=cachedPhaintPng(fourth.cache,codec);
  assert.deepEqual(await fifth.pack(input),Uint8Array.of(17,17),'внешняя правка буфера не меняет блок');
  assert.equal(calls,2);
});

test('wp1: первое сохранение после открытия использует проверенный блок и байты восстановленного PNG',async()=>{
  const original=new Uint8Array(8300).fill(5),restored=new Uint8Array(8400).fill(7);
  const codec=mock(async()=>Uint8Array.of(9,8,7));
  const bytes=await encodePhaint({...page,objects:[image(1,original)]},codec);
  const opening=cachedPhaintPng(new Map(),{...mock(async()=>undefined),async unpack(){return restored;}});
  const data=await decodePhaint(bytes,opening);
  assert.equal(opening.cache.size,1);
  let calls=0;
  const writing=cachedPhaintPng(structuredClone(opening.cache),mock(async()=>{calls++;return undefined;}));
  assert.deepEqual(await encodePhaint(data,writing),await encodePhaint(data,codec));
  assert.equal(calls,0,'повторного сжатия нет');
  await writing.pack(original);
  assert.equal(calls,1,'другие байты не дают попадания');
  const failed=cachedPhaintPng(new Map(),mock(async()=>undefined));
  await assert.rejects(decodePhaint(bytes,failed));
  assert.equal(failed.cache.size,0,'ошибка декодирования не оставляет блок');
});

test('wp1: ошибки и невыгодная упаковка не попадают в кэш, резерв файла при попадании не обходится',async()=>{
  const png=new Uint8Array(8192);
  const data={...page,objects:[image(1,png)]};
  const source=await encodePhaint(data);
  for(const pack of [async()=>undefined,async()=>png,async()=>{throw new Error();}]){
    const codec=cachedPhaintPng(new Map(),mock(pack));
    assert.deepEqual(await encodePhaint(data,codec),source);
    assert.equal(codec.cache.size,0);
  }
  const codec=mock(async bytes=>bytes.slice(0,2));
  // При резерве до 8 МиБ восстановленного PNG на каждый wp1 все 25 не помещаются.
  const available=cachedPhaintPng(new Map(),codec);
  const objects=[];
  for(let i=0;i<25;i++){
    png[0]=i;await available.pack(png);objects.push(image(i+1,png));
  }
  assert.equal(available.cache.size,25);
  const warm=cachedPhaintPng(available.cache,codec);
  const full={...page,objects};
  assert.deepEqual(await encodePhaint(full,warm),await encodePhaint(full,codec));
  assert.ok(warm.cache.size>0&&warm.cache.size<25);
});

test('wp1: кэш ограничен одновременно по числу записей и сумме сжатых байтов',async()=>{
  const small=cachedPhaintPng(new Map(),mock(async b=>b.slice(0,2)));
  const png=new Uint8Array(8192);
  for(let i=0;i<260;i++){
    png[0]=i;png[1]=i>>>8;
    assert.ok(await small.pack(png));
  }
  assert.equal(small.cache.size,256);
  const mb=1024*1024,block=new Uint8Array(6*mb);
  const large=cachedPhaintPng(new Map(),mock(async()=>block));
  const bytes=new Uint8Array(block.length+1);
  for(let i=0;i<3;i++){
    bytes[0]=i;
    assert.equal(await large.pack(bytes),block,'превышение лимита кэша не меняет упаковку');
  }
  assert.equal(large.cache.size,2);
  assert.equal([...large.cache.values()].reduce((n,b)=>n+b.size,0),12*mb);
});
