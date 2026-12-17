// Проверяем готовый PNG независимым декодером, в том числе неполные байты в конце строк.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { adaptivePng,monochromePng,readPng } from '../src/files/png-compression.ts';

const UPNG=createRequire(import.meta.url)('@pdf-lib/upng').default as typeof import('@pdf-lib/upng');
function decode(png:Uint8Array){
  readPng(png,true);
  const image=UPNG.decode(png.buffer as ArrayBuffer);
  return {image,rgba:new Uint8ClampedArray(UPNG.toRGBA8(image)[0])};
}

test('палитра без потерь: 1, 2, 4 и 8 бит, ширина не кратна восьми',()=>{
  const w=19,h=17,pixels=new Uint8ClampedArray(4*w*h);
  for(const [count,depth] of [[1,1],[2,1],[3,2],[4,2],[5,4],[16,4],[17,8],[256,8]]){
    for(let i=0;i<w*h;i++){
      const tone=i%count;
      pixels.set([tone,tone,tone,255],4*i);
    }
    const {image,rgba}=decode(adaptivePng(pixels,w,h,100)!);
    assert.equal(image.depth,depth);assert.equal(image.ctype,3);
    assert.equal(image.tabs.PLTE!.length,count*3);
    assert.deepEqual(rgba,pixels);
  }
  pixels[1]=100;
  assert.equal(adaptivePng(pixels,w,h,100),undefined,'257 цветов не укладываются без потерь');
  pixels[3]=190;
  assert.equal(adaptivePng(pixels,w,h,50),undefined,'прозрачные картинки обрабатываются отдельно');
});

test('скриншот: ограничение отклонения каждого канала, чёрные буквы, тонкие линии и цветные детали',()=>{
  const w=113,h=87,pixels=new Uint8ClampedArray(4*w*h).fill(255);
  for(let i=0;i<256;i++){
    pixels.set([i,i,i,255],i*4);
    pixels.set([i,65,161,255],(256+i)*4);
    pixels.set([70,i,255-i,255],(512+i)*4);
  }
  const copy=pixels.slice();
  let previous=257;
  for(const [quality,max] of [[92,3],[80,8],[40,24]]){
    const {image,rgba}=decode(adaptivePng(pixels,w,h,quality)!);
    const shades=image.tabs.PLTE!.length/3;
    assert.ok(shades<previous);previous=shades;
    assert.ok(rgba.every((c,i)=>Math.abs(c-pixels[i])<=max));
    assert.equal(rgba[0],0);assert.equal(rgba[255*4],255);
    assert.ok(rgba[4]>0&&rgba[254*4]<255,'соседние оттенки не сливаются с белым и чёрным');
  }
  assert.deepEqual(pixels,copy);
});

test('пёстрый растр: отказываемся от палитры при слишком большом разбросе цветов',()=>{
  const w=100,h=100,pixels=new Uint8ClampedArray(4*w*h);
  for(let i=0;i<w*h;i++)pixels.set([i%100,Math.floor(i/100),36,255],4*i);
  assert.equal(adaptivePng(pixels,w,h,80),undefined);
  // При небольшом числе цветов нельзя объединить далёкие тона ради попадания в 256 ячеек.
  for(let i=0;i<w*h;i++)pixels.set([i%8*32,(i>>3)%8*32,(i>>6)%8*32,255],4*i);
  assert.equal(adaptivePng(pixels,w,h,80),undefined);
});

test('один бит на пиксель: порог яркости 128 и выравнивание каждой строки',()=>{
  const w=13,h=5,pixels=new Uint8ClampedArray(4*w*h);
  const colors=[[127,127,127],[128,128,128],[255,0,0],[0,255,0],[0,0,255],[255,255,255],[0,0,0]];
  const expected=[0,255,0,255,0,255,0];
  for(let i=0;i<w*h;i++)pixels.set([...colors[i%colors.length],255],4*i);
  const copy=pixels.slice();
  const png=monochromePng(pixels,w,h);
  const {image,rgba}=decode(png);
  assert.equal(image.depth,1);assert.equal(image.ctype,0);
  assert.equal(readPng(png).expected,h*(1+Math.ceil(w/8)));
  assert.ok(rgba.every((c,i)=>c===(i%4===3?255:expected[(i>>2)%expected.length])));
  assert.deepEqual(pixels,copy);
});

test('чёрно-белый режим сохраняет все значения альфы',()=>{
  const w=32,h=8,pixels=new Uint8ClampedArray(4*w*h);
  for(let i=0;i<w*h;i++)pixels.set([i,i,i,i],4*i);
  const {image,rgba}=decode(monochromePng(pixels,w,h));
  assert.equal(image.ctype,4);
  assert.ok(rgba.every((c,i)=>c===(i%4===3?pixels[i]:pixels[i]<128?0:255)));
});
