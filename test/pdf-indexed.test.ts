// Проверяем результат упаковки независимым чтением строк PDF, включая неполные байты.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { PDFArray, PDFContext, PDFHexString, PDFName, PDFNumber, type PDFRawStream } from 'pdf-lib';
import { compactPdfImage } from '../electron/pdf-image.ts';

const name=PDFName.of,width=259,height=91;
const attributes={Type:'XObject',Subtype:'Image',Width:width,Height:height,BitsPerComponent:8};

function decode(image:PDFRawStream,bits:number):Buffer {
  const dict=image.dict,space=dict.lookup(name('ColorSpace'),PDFArray);
  assert.equal(space.get(0),name('Indexed'));
  assert.equal(dict.lookup(name('BitsPerComponent'),PDFNumber).asNumber(),bits);
  const table=Buffer.from(space.lookup(3,PDFHexString).asBytes());
  assert.equal(table.length,3*(1+space.lookup(2,PDFNumber).asNumber()));
  const samples=inflateSync(image.contents),stride=Math.ceil(width*bits/8);
  assert.equal(samples.length,height*stride);
  const rgb=Buffer.alloc(width*height*3);
  for(let y=0;y<height;y++){
    const row=samples.subarray(y*stride,(y+1)*stride);
    for(let x=0;x<width;x++){
      const start=x*bits,index=(row[Math.floor(start/8)]>>(8-bits-start%8))&((1<<bits)-1);
      rgb.writeUIntBE(table.readUIntBE(3*index,3),3*(y*width+x),3);
    }
    const padding=stride*8-width*bits;
    assert.equal(row[stride-1]&((1<<padding)-1),0);
  }
  return rgb;
}

test('PDF: чёрно-белый скриншот занимает бит на пиксель с исходными ICC и альфа-маской',()=>{
  const ctx=PDFContext.create(),icc=ctx.register(ctx.stream('ICC',{N:3}));
  const alpha=ctx.register(ctx.flateStream(Buffer.alloc(width*height,127),{...attributes,ColorSpace:'DeviceGray'}));
  for(const first of [0xffffff,0]){
    const rgb=Buffer.alloc(width*height*3);
    for(let i=0;i<width*height;i++)rgb.writeUIntBE(i%11<5?first:0xffffff-first,3*i,3);
    const source=ctx.flateStream(rgb,{...attributes,ColorSpace:['ICCBased',icc],SMask:alpha});
    const image=compactPdfImage(source);
    assert.ok(image);
    assert.deepEqual(decode(image,1),rgb);
    assert.equal(image.dict.lookup(name('ColorSpace'),PDFArray).lookup(1,PDFArray).get(1),icc);
    assert.equal(image.dict.get(name('SMask')),alpha);
    assert.equal(source.dict.lookup(name('BitsPerComponent'),PDFNumber).asNumber(),8);
  }
});

test('PDF: компактные индексы палитры восстанавливают все цвета вплоть до границы строки',()=>{
  const ctx=PDFContext.create();
  for(const [colors,bits] of [[2,1],[3,2],[4,2],[5,4],[16,4],[17,8]]) {
    let seed=61212;
    const rgb=Buffer.alloc(width*height*3);
    for(let i=0;i<width*height;i++){
      seed=Math.imul(seed,1664525)+1013904223;
      rgb.writeUIntBE((seed>>>16)%colors*0x010903+0x335511,3*i,3);
    }
    const image=compactPdfImage(ctx.flateStream(rgb,{...attributes,ColorSpace:'DeviceRGB'}));
    assert.ok(image);
    assert.deepEqual(decode(image,bits),rgb);
  }
});

test('PDF: сдвинутые строки остаются побайтными, когда Deflate сжимает их лучше',()=>{
  const ctx=PDFContext.create();
  for(const colors of [4,16]){
    const rgb=Buffer.alloc(width*height*3);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const index=(x-y+width)%width%colors;
      rgb.writeUIntBE(index*0x010903+0x335511,3*(y*width+x),3);
    }
    const image=compactPdfImage(ctx.flateStream(rgb,{...attributes,ColorSpace:'DeviceRGB'}));
    assert.ok(image);
    assert.deepEqual(decode(image,8),rgb);
  }
});
