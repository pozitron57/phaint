// Независимый PNG-декодер проверяет неизменность пикселей на всех уровнях сжатия.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {constants,crc32,deflateSync} from 'node:zlib';
import {compactEmbeddedPng,recompressPng,screenshotPng} from '../src/files/png-compression.ts';
const UPNG=createRequire(import.meta.url)('@pdf-lib/upng').default as typeof import('@pdf-lib/upng');

test('PNG: 0–9 меняет только сжатие, пиксели и прозрачность совпадают',()=>{
  const w=160,h=90,pixels=new Uint8Array(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=4*(y*w+x);pixels[i]=x%31;pixels[i+1]=y%37;pixels[i+2]=(x+y)%53;pixels[i+3]=x%7===0?80:255;}
  const png=new Uint8Array(UPNG.encode([pixels.buffer],w,h,0)),sizes:number[]=[];
  for(let level=0;level<=9;level++){
    const result=recompressPng(png,level),decoded=UPNG.decode(result.buffer as ArrayBuffer);
    assert.equal(decoded.width,w);assert.equal(decoded.height,h);
    assert.deepEqual(new Uint8Array(UPNG.toRGBA8(decoded)[0]),pixels);sizes.push(result.length);
  }
  assert.ok(sizes[6]<sizes[0]/4&&sizes[9]<sizes[0]/4,'сжатие действует');
  assert.throws(()=>recompressPng(png,-1));assert.throws(()=>recompressPng(png,10));assert.throws(()=>recompressPng(png,.5));assert.throws(()=>recompressPng(png.subarray(0,25),6));
});

test('вложенный PNG: смена фильтров строк сохраняет пиксели RGB/RGBA, полупрозрачность и DPI',async()=>{
  // Свой фильтр у каждой строки. Эталон берём у независимого декодера UPNG.
  const chunk=(type:string,data:Buffer)=>{
    const bytes=Buffer.alloc(data.length+12);
    bytes.writeUInt32BE(data.length);bytes.write(type,4);data.copy(bytes,8);
    bytes.writeUInt32BE(crc32(bytes.subarray(4,-4)),bytes.length-4);return bytes;
  };
  const w=800,h=200,header=Buffer.alloc(13);
  header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;
  const dpi=chunk('pHYs',Buffer.from([0,0,22,37,0,0,22,37,1]));
  for(const channels of [3,4]){
    header[9]=channels===3?2:6;
    const stride=w*channels+1,rows=Buffer.alloc(h*stride);
    for(let y=0;y<h;y++){
      rows[y*stride]=y%5;
      for(let x=0;x<w;x++){
        const color=(x+(y%5)*17)%64;
        if(color<7)rows[y*stride+1+x*channels+(y%5)%channels]=x*(y%5)+color;
      }
    }
    const packed=deflateSync(rows,{strategy:constants.Z_HUFFMAN_ONLY});
    const png=Uint8Array.from(Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),dpi,
      chunk('IDAT',packed.subarray(0,200)),chunk('IDAT',packed.subarray(200)),chunk('IEND',Buffer.alloc(0))]));
    const out=await compactEmbeddedPng(png);
    assert.ok(out.length<png.length);
    assert.ok(Buffer.from(out).includes(dpi));
    assert.deepEqual(UPNG.toRGBA8(UPNG.decode(out.buffer as ArrayBuffer)),UPNG.toRGBA8(UPNG.decode(png.buffer)));
    assert.equal(await compactEmbeddedPng(out),out);
  }
});

test('палитра снимка: белое поле, чёрные буквы, сглаживание, цветные пометки и отказ для альфы',()=>{
  const width=400,height=120,pixels=new Uint8ClampedArray(width*height*4).fill(255);
  for(let i=0;i<width*height;i+=4){
    const gray=i%256;
    pixels.set([gray,gray,gray,255],i*4);
  }
  pixels.set([10,120,245,255],4);
  for(const quality of [80,100]){
    const png=screenshotPng(pixels,width,height,quality)!;
    const image=UPNG.decode(png.buffer as ArrayBuffer),result=new Uint8ClampedArray(UPNG.toRGBA8(image)[0]);
    assert.equal(image.ctype,3);assert.equal(image.width,width);assert.equal(image.height,height);
    assert.deepEqual(result.slice(0,12),pixels.slice(0,12));
    if(quality===100)assert.deepEqual(result,pixels);
    else{
      assert.ok(image.tabs.PLTE!.length<3*32);
      assert.ok(pixels.every((value,i)=>Math.abs(result[i]-value)<=19));
    }
  }
  pixels[3]=190;
  assert.equal(screenshotPng(pixels,width,height,80),undefined);
  for(let i=0;i<width*height;i++)pixels.set([i%256,i%256,i%256,255],i*4);
  assert.equal(screenshotPng(pixels,width,height,50),undefined,'плавный градиент без однотонного фона');
});
