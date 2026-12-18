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

test('один бит на пиксель: базовый порог яркости 128 и выравнивание каждой строки',()=>{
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

test('один бит сохраняет тонкие серые штрихи на белом, не утолщая тёмный стержень',()=>{
  const w=17,h=11,pixels=new Uint8ClampedArray(4*w*h).fill(255);
  const put=(x:number,y:number,v:number)=>pixels.set([v,v,v,255],4*(y*w+x));
  for(let y=0;y<h;y++){
    put(1,y,169);put(2,y,0);put(3,y,169); // тёмная линия со сглаженными краями
    put(6,y,180);put(7,y,180); // линия поделена поровну между двумя столбцами
    put(10,y,213);put(11,y,179);put(12,y,204); // размытый индекс
    put(15,y,244); // слабый шум на фоне
  }
  const copy=pixels.slice(),{image,rgba}=decode(monochromePng(pixels,w,h));
  assert.equal(image.depth,1);assert.equal(image.ctype,0);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    assert.equal(rgba[4*(y*w+x)],[2,6,11].includes(x)?0:255,`x=${x}, y=${y}`);
  }
  assert.deepEqual(pixels,copy);
});

test('один бит не разрывает тонкие поперечины и диагонали букв',()=>{
  const w=21,h=21,pixels=new Uint8ClampedArray(4*w*h).fill(255);
  const put=(x:number,y:number,v:number)=>pixels.set([v,v,v,255],4*(y*w+x));
  for(let x=1;x<w-1;x++){
    put(x,2,[0,148,185,196][x%4]);
    put(x,7+Math.floor(x/2),x%2?174:149);
  }
  const {rgba}=decode(monochromePng(pixels,w,h));
  assert.deepEqual(rgba,pixels.map(v=>v===255?255:0));
});

test('один бит сохраняет ровный край засечек при разных размерах скриншота',()=>{
  // Яркости из «сопротивление» после уменьшения 1378 × 396. Проверяем
  // и повороты, чтобы коррекция не зависела от направления обхода строк.
  const check=(patch:number[][],expected:string[])=>{
    for(let turn=0;turn<4;turn++){
      const w=patch[0].length,h=patch.length;
      const pixels=Uint8ClampedArray.from(patch.flatMap(row=>row.flatMap(v=>[v,v,v,255])));
      const {image,rgba}=decode(monochromePng(pixels,w,h));
      assert.equal(image.depth,1);
      const actual=patch.map((row,y)=>row.map((_,x)=>rgba[4*(y*w+x)]?' ':'#').join(''));
      assert.deepEqual(actual,expected,`поворот ${turn*90}°`);
      patch=patch[0].map((_,x)=>patch.map(row=>row[x]).reverse());
      expected=Array.from(expected[0],(_,x)=>expected.map(row=>row[x]).reverse().join(''));
    }
  };
  // 1100 px. Над концами засечки диагональный минимум давал два выступа.
  check([
    [255,255,255,255,255,255,255,255,255],
    [255,255,255,255,255,255,255,255,255],
    [254,239,203,194,193,193,199,222,255],
    [252,229,167, 82, 16, 47,152,200,255],
    [252,255,255,163,  2, 85,251,255,255],
    [251,255,255,180,  3, 94,255,255,255],
  ],['         ','         ','         ','  ###### ','    ##   ','    ##   ']);
  // 960 px. Над тёмным стержнем выпадала середина тонкой засечки.
  check([
    [255,255,255,255,255,255,255,255,255],
    [255,255,254,254,254,254,254,255,255],
    [247,238,173,149,148,149,171,246,245],
    [254,252,240,135,  5,129,239,253,253],
    [255,255,255,201,  2,207,255,255,255],
  ],['         ','         ','  #####  ','   ###   ','    #    ']);
  // 720 px. Серые пиксели по краям — единственные концы засечки.
  check([
    [255,255,255,255,255,255,255],
    [247,244,229,224,227,239,250],
    [243,235,168, 56,136,221,251],
    [255,255,222, 46,193,255,255],
    [255,255,224, 50,197,255,255],
  ],['       ','       ','  ###  ','   #   ','   #   ']);
});

test('один бит не выделяет полосы на ровном сером фоне и не склеивает соседние строки',()=>{
  const w=9,h=16,pixels=new Uint8ClampedArray(4*w*h).fill(255);
  for(let y=3;y<=12;y++)for(let x=0;x<w;x++)pixels.set([165,165,165,255],4*(y*w+x));
  // Между левым и правым краями нельзя искать минимум яркости.
  pixels.set([255,255,255,255],4*(w*8-2));
  pixels.set([150,150,150,255],4*(w*8-1));
  pixels.set([255,255,255,255],4*w*8);
  const {rgba}=decode(monochromePng(pixels,w,h));
  assert.ok(rgba.every(v=>v===255));
});

test('чёрно-белый режим сохраняет все значения альфы',()=>{
  const w=32,h=8,pixels=new Uint8ClampedArray(4*w*h);
  for(let i=0;i<w*h;i++)pixels.set([i,i,i,i],4*i);
  const {image,rgba}=decode(monochromePng(pixels,w,h));
  assert.equal(image.ctype,4);
  assert.ok(rgba.every((c,i)=>c===(i%4===3?pixels[i]:pixels[i]<128?0:255)));
});
