// Компактный синтаксис SVG не меняет квадратичные сегменты и данные для редактирования.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loopsToSvg, encodeSvg, nativeSvgData, encodeData, decodeData } from '../src/files/codec.ts';
import { makeStroke, makeImage } from '../src/core/types.ts';
import { shapeData, shapePoints, strokeLoops } from '../src/core/shapes.ts';
import { maskedSvg } from '../src/core/svg-mask.ts';

// Независимый разбор в абсолютные квадратичные сегменты, включая отражение T и повтор команд.
function segments(path:string):number[][] {
  const tokens=path.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+)(?:e[-+]?\d+)?/g)!;
  let i=0,cmd='',x=0,y=0,cx=0,cy=0;const out:number[][]=[];
  const value=()=>Number(tokens[i++]);
  while(i<tokens.length){
    if(/^[a-zA-Z]$/.test(tokens[i]))cmd=tokens[i++];
    const lower=cmd.toLowerCase(),relative=lower===cmd;
    if(lower==='z')continue;
    if(lower==='m'){x=value();y=value();cx=x;cy=y;continue;}
    assert.ok(lower==='q'||lower==='t');
    const a=lower==='q'?value()+(relative?x:0):2*x-cx,b=lower==='q'?value()+(relative?y:0):2*y-cy;
    const u=value()+(relative?x:0),v=value()+(relative?y:0);out.push([x,y,a,b,u,v]);x=u;y=v;cx=a;cy=b;
  }
  return out;
}
function legacy(p:Float32Array):string {
  const n=p.length/2,num=(x:number)=>String(Math.round(x*1000)/1000);
  let out=`M${num((p.at(-2)!+p[0])/2)} ${num((p.at(-1)!+p[1])/2)}`;
  for(let i=0;i<n;i++){const j=(i+1)%n;out+=`${i%16===0?`Q${num(p[2*i])} ${num(p[2*i+1])} `:'T'}${num((p[2*i]+p[2*j])/2)} ${num((p[2*i+1]+p[2*j+1])/2)}`;}
  return out+'Z';
}
test('компактный путь: относительные координаты, знак вместо пробела и повтор команд сохраняют каждый сегмент',()=>{
  for(const offset of [0,.0001,-.0001,4000,-4000]){
    const p=Float32Array.from(Array.from({length:257},(_,i)=>[offset+100*Math.cos(i*.13),offset-50*Math.sin(i*.07)]).flat());
    const compact=loopsToSvg([p]),previous=legacy(p),a=segments(compact),b=segments(previous);
    assert.equal(a.length,b.length);
    a.forEach((row,i)=>row.forEach((value,k)=>assert.ok(Math.abs(value-b[i][k])<1e-7)));
    assert.ok(compact.length<previous.length);
  }
});
test('служебные данные сжимаются и для собственной ручки, точность нажима не теряется',async()=>{
  const objects=Array.from({length:90},(_,i)=>makeStroke(i+1,i+1,i*20,0,Float32Array.of(0,0,.7,10,20,2.5,25,0,1.3),'#315ca8'));
  const data={objects,grid:{enabled:false,step:24},view:{scale:1,rotSteps:0,x:0,y:0}};
  const svg=await encodeSvg(data);assert.match(svg,/deflate-base64/);assert.deepEqual(await nativeSvgData(svg),data);
});
test('качество SVG: ошибка округления ограничена и не накапливается на длинном контуре',()=>{
  const p=Float32Array.from(Array.from({length:4097},(_,i)=>[i*.137+Math.sin(i*.17)*9,Math.cos(i*.11)*25]).flat());
  const lengths=[];
  for(const precision of [3,2,1]){
    const path=loopsToSvg([p],precision);lengths.push(path.length);
    if(precision===3)continue;
    const decoded=segments(path),eps=.5/10**precision+1e-6;
    assert.equal(decoded.length,p.length/2);
    decoded.forEach((s,i)=>{
      const j=(i+1)%(p.length/2);
      assert.ok(Math.abs(s[2]-p[i*2])<=eps&&Math.abs(s[3]-p[i*2+1])<=eps,'контрольная точка');
      assert.ok(Math.abs(s[4]-(p[i*2]+p[j*2])/2)<=eps&&Math.abs(s[5]-(p[i*2+1]+p[j*2+1])/2)<=eps,'конец сегмента');
    });
  }
  assert.ok(lengths[0]>lengths[1]&&lengths[1]>lengths[2]);
});
test('качество SVG: точные данные пера восстанавливаются и из компактного экспорта',async()=>{
  const data={objects:[makeStroke(1,1,20,40,Float32Array.of(0,0,1.77,25.123,35.666,2.34,50,10,1.24),'#315ca8')],grid:{enabled:false,step:24},view:{x:0,y:0,scale:1,rotSteps:0}};
  assert.deepEqual(await nativeSvgData(await encodeSvg(data,true,1)),data);
  assert.equal(await nativeSvgData(await encodeSvg(data,false,1)),null);
});
test('маски: одинаковые матрицы пишутся один раз, все капсулы и радиусы сохраняются',()=>{
  const m=[.5,0,0,.75,100,200],marks=[[10,10,10,10,12,...m],[10,10,20,20,12,...m],[30,30,40,40,6,...m],[40,40,50,50,6]];
  const svg=maskedSvg('<path d="M0 0H100V100H0Z"/>',100,100,marks);
  assert.equal(svg.split('transform="matrix(').length-1,2);
  assert.match(svg,/M10 10L10 10M10 10L20 20/);assert.match(svg,/stroke-width="24"/);assert.match(svg,/stroke-width="12"/);
});

const page={grid:{enabled:false,step:24},view:{scale:1,rotSteps:0,x:0,y:0}};

test('перекрытия маркера: повторные проходы одного жеста занимают место только по границе пятна',async()=>{
  const stroke=(passes:number)=>{
    const pts=Float32Array.from(Array.from({length:passes+1},(_,i)=>[i%2*180,0,24]).flat());
    return {...makeStroke(8,3,200,100,pts,'#79ad65'),marker:true,opacity:.35,groups:['урок']};
  };
  const a=stroke(6),b=stroke(60),data={...page,objects:[b]};
  const svg=await encodeSvg(data),saved=(await nativeSvgData(svg))!;
  const spot=saved.objects[0];assert.ok(spot.kind==='vector'&&spot.marker&&spot.multiply&&spot.native);
  assert.equal(spot.fill,b.color);assert.equal(spot.opacity,b.opacity);assert.deepEqual(spot.groups,b.groups);
  assert.deepEqual(spot.bbox,b.bbox);assert.equal(spot.id,b.id);assert.equal(spot.z,b.z);
  assert.equal(svg.split(spot.d).length,2,'путь в SVG записан один раз');
  assert.ok(svg.length<loopsToSvg(strokeLoops(b)).length/4);
  const shorter=await encodeSvg({...page,objects:[a]});
  assert.ok(svg.length<shorter.length*1.1,'длина файла не растёт с числом одинаковых проходов');
  const recovery=encodeData(data);
  assert.doesNotMatch(recovery,/"pts"/);assert.deepEqual(decodeData(recovery),saved);
  assert.deepEqual(await nativeSvgData(await encodeSvg(saved)),saved);
  const options={quality:'compact' as const,editable:true,compression:12};
  const lossy={...saved,exportOptions:options};
  const editable=await encodeSvg(lossy,true,1),visual=await encodeSvg(lossy,false,1);
  assert.deepEqual(await nativeSvgData(editable),saved,'экспорт с редактированием восстанавливает рабочую границу');
  assert.ok(editable.length<=svg.length,'экспорт с редактированием выбирает меньшую запись');
  assert.ok(/<path d="([^"]+)"/.exec(visual)![1].length<spot.d.length,'чистый SVG упрощает границу');
  assert.equal(b.pts.length,61*3);
  const simple={...makeStroke(1,1,0,0,Float32Array.of(0,0,12,100,20,12,200,30,12),'#abcdef'),marker:true,opacity:.4};
  assert.deepEqual((await nativeSvgData(await encodeSvg({...page,objects:[simple]})))?.objects,[simple]);
});

test('параметры фигуры заменяют только точно воспроизводимую ось, в том числе у старых файлов',async()=>{
  const shape={...shapeData('sine'),cycles:12},pts=shapePoints(shape,2.25);
  const sine={...makeStroke(1,1,20,40,pts,'#315ca8'),shape};
  const data={...page,objects:[sine]},compact=encodeData(data);
  assert.ok(compact.length<pts.byteLength/10);assert.equal(JSON.parse(compact).objects[0].pts,undefined);
  assert.deepEqual(decodeData(compact),data);assert.deepEqual(await nativeSvgData(await encodeSvg(data)),data);
  const previous=JSON.parse(compact);previous.version=2;delete previous.objects[0].width;
  const old=pts.slice();old[3]+=.25;
  previous.objects[0].pts=Buffer.from(old.buffer).toString('base64');
  const loaded=decodeData(JSON.stringify(previous)),saved=encodeData(loaded);
  assert.equal(JSON.parse(saved).objects[0].pts,previous.objects[0].pts);
  assert.deepEqual(decodeData(saved),loaded);
  const invalid=JSON.parse(compact);invalid.objects[0].shape.frame.a=1e12;
  assert.throws(()=>decodeData(JSON.stringify(invalid)));
});

test('копии одного растра с разными размерами, масками и порядком слоёв делят одни пиксели',async()=>{
  const source='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6foAAAAASUVORK5CYII=';
  const a=makeImage(8,2,40,50,12,10,source);
  const b={...makeImage(1,1,80,40,8,13,source),erasures:[[2,1,6,6,1]],groups:['a']};
  const data={...page,objects:[a,b]};
  for(const svgVersion of ['1.1','2.0'] as const){
    const svg=await encodeSvg({...data,svgVersion});
    assert.equal(svg.split(source).length,2);assert.equal(svg.match(/<use /g)?.length,2);
    assert.match(svg,svgVersion==='1.1'?/xlink:href="#phaint-image-8"/:/ href="#phaint-image-8"/);
    assert.deepEqual(await nativeSvgData(svg),data);
    const visual=await encodeSvg({...data,svgVersion},false);
    assert.doesNotMatch(visual,/<!--phaint-(asset|end)-/);
    assert.match(visual,/<symbol id="phaint-image-8"/);
    assert.equal(visual.match(/href="#phaint-image-8"/g)?.length,2);
    assert.match(visual,/mask="url\(#phaint-mask-1\)"/);
  }
  const backup=encodeData(data);assert.equal(backup.split(source).length,2);
  const raw=JSON.parse(backup);raw.objects.reverse();
  assert.deepEqual(decodeData(JSON.stringify(raw)).objects,[b,a]);
  raw.objects[0].imageRef=42;assert.throws(()=>decodeData(JSON.stringify(raw)));
});

test('рабочий SVG пишет D/F в тысячных без дополнительного округления, включая отрицательные координаты',async()=>{
  const pts=Float32Array.of(0,0,1.3,-4.114,7.89,2.1,-13.21,17.1,2.93);
  const stroke={...makeStroke(8,3,-4.5,72,pts,'#254a81'),brush:'round' as const};
  for(const o of [stroke,{...stroke,nibAngle:.51,nibAspect:.14}]){
    const loops=strokeLoops(o),a=segments(loopsToSvg(loops)),b=segments(loopsToSvg(loops,3,1000));
    assert.equal(a.length,b.length);
    a.forEach((row,i)=>row.forEach((value,k)=>assert.ok(Math.abs(value-b[i][k]/1000)<1e-7)));
    const data={...page,objects:[o]};
    const svg=await encodeSvg(data);
    assert.match(svg,/transform="translate\(-4.5 72\) scale\(\.001\)"/);
    assert.deepEqual(await nativeSvgData(svg),data);
    const masked={...o,erasures:[[0,0,10,5,4]]};
    const maskSvg=await encodeSvg({...page,objects:[masked]});
    assert.match(maskSvg,/<g transform="translate\(-4.5 72\)"><defs><mask/);
    assert.match(maskSvg,/<g mask="[^"]+"><path [^>]+transform="scale\(\.001\)"/);
  }
});

test('рабочий SVG сокращает перекрытия на изгибах обычной записи без потерь нажима',async()=>{
  const pts=Float32Array.from(Array.from({length:60},(_,i)=>[i*.7,2*Math.sin(i),2+Math.cos(i)]).flat());
  const ink={...makeStroke(1,1,20,40,pts,'#254a81'),brush:'round' as const};
  const data={...page,objects:[ink]},svg=await encodeSvg(data),plain=await encodeSvg({...data,rasterOutput:true},false);
  assert.ok(svg.length<plain.length*.65);
  assert.deepEqual(await nativeSvgData(svg),data);
  assert.equal(await encodeSvg((await nativeSvgData(svg))!),svg);
});
