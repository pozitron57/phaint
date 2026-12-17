// Синтетические скриншоты: белые просветы, тонкие подписи, полутоновые иллюстрации.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {screenshotRegions} from '../src/files/photo-regions.ts';

function page(w=420,h=300){
  const pixels=new Uint8ClampedArray(4*w*h).fill(255);
  const draw=(x:number,y:number,width:number,height:number,color:(u:number,v:number)=>number)=>{
    for(let v=0;v<height;v++)for(let u=0;u<width;u++){
      const i=4*((y+v)*w+x+u),value=color(u,v);
      pixels[i]=pixels[i+1]=pixels[i+2]=value;
    }
  };
  const line=(y:number)=>draw(10,y,w-20,14,(u,v)=>u%9<3||v===2?32:255);
  const photo=(x:number,y:number,width:number,height:number)=>
    draw(x,y,width,height,(u,v)=>122+64*Math.sin(u/7)+52*Math.cos(v/12));
  return {pixels,draw,line,photo,regions:()=>screenshotRegions(pixels,w,h)};
}

test('поиск фотографий: белые поля и текст остаются вне прямоугольников, снимок не меняется',()=>{
  const p=page();p.line(14);p.line(58);p.line(242);
  p.photo(30,80,164,154);
  p.photo(200,80,180,154);
  const before=p.pixels.slice(),regions=p.regions()!;
  assert.equal(regions.length,2);
  const [a,b]=regions;
  assert.ok(a.x<30&&a.x+a.width>194&&b.x<200&&b.x+b.width>380);
  assert.ok(a.x+a.width<=b.x);
  for(const z of regions){
    assert.ok(z.y>=72&&z.y<80&&z.y+z.height>234&&z.y+z.height<=242);
  }
  assert.deepEqual(p.pixels,before);
});

test('поиск фотографий: два ряда иллюстраций и разные отступы от подписей',()=>{
  const p=page();p.line(6);p.line(134);p.line(279);
  p.photo(100,30,254,96);
  p.draw(30,156,146,116,(u,v)=>(u*173+v*87+u*v)%250);
  const [a,b]=p.regions()!;
  assert.ok(a.y<30&&a.y+a.height>126&&a.y+a.height<=134);
  assert.ok(b.y>=148&&b.y<156&&b.y+b.height>272&&b.y+b.height<=279);
  assert.ok(b.x<30&&b.x+b.width>176);
});

test('поиск фотографий: схема с тонкими линиями и однотонный значок с мягкими краями',()=>{
  const p=page();p.line(10);p.line(258);
  p.draw(20,65,215,132,(x,y)=>x===20||x===170||y%43===0?0:255);
  p.draw(272,72,112,112,(x,y)=>170+Math.min(85,Math.max(0,Math.hypot(x-56,y-56)-42)*8));
  assert.deepEqual(p.regions(),[]);
});

test('поиск фотографий: не захватываем подпись без свободного поля под ней',()=>{
  const p=page();p.line(10);p.line(40);
  p.photo(50,56,320,186);
  assert.deepEqual(p.regions(),[]);
});

test('поиск фотографий: прозрачность, сплошное фото и касание края исключают разделение',()=>{
  const p=page();p.line(12);p.photo(30,60,278,195);
  p.pixels[p.pixels.length-1]=254;
  assert.equal(p.regions(),undefined);
  const q=page();q.photo(0,0,420,300);
  assert.equal(q.regions(),undefined);
  const r=page();r.photo(70,50,264,181);
  assert.equal(r.regions(),undefined,'фотография с белой рамкой');
  r.line(5);r.photo(0,50,70,181);
  assert.equal(r.regions(),undefined,'нет места для белого поля');
});
