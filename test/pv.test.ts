// Кривые на осях C: точка контакта, ход пера, масштаб от нуля и параметры после обмена SVG.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matApply, matInvert } from '../src/core/geom.ts';
import { nearestPvRatio, pvAxes, pvIntersection, pvPoint, pvThrough } from '../src/core/pv.ts';
import { identity, rebuildShape, shapeData, shapePoints } from '../src/core/shapes.ts';
import { transformObject } from '../src/core/transform.ts';
import { makeStroke } from '../src/core/types.ts';
import { decodeData, encodeData, encodeSvg, nativeSvgData } from '../src/files/codec.ts';

const near=(a:number,b:number,tolerance=1e-5)=>assert.ok(Math.abs(a-b)<tolerance, `${a} ≠ ${b}`);

test('pV: оси задают ноль и направления во всех четвертях после поворота и растяжения',()=>{
  for(const length of [-500,500])for(const height of [-300,300]){
    const shape={...shapeData('coordinates'),length,height};
    const axes={...makeStroke(1,1,60,470,shapePoints(shape,4),'#000000'),shape};
    const moved=transformObject(axes,{a:2,b:1,c:1,d:-1,e:30,f:450},true);
    assert.equal(moved.kind,'stroke');
    const {frame,width,height:h}=pvAxes(moved)!;
    near(frame.e,moved.ox);near(frame.f,moved.oy);
    near(Math.hypot(frame.a,frame.b),1);near(Math.hypot(frame.c,frame.d),1);
    near(frame.a*frame.c+frame.b*frame.d,0);
    const v=matApply(frame,width,0),p=matApply(frame,0,h);
    near(v.x-moved.ox,moved.pts[3],.001);near(p.y-moved.oy,moved.pts[7],.001);
  }
  assert.equal(pvThrough({x:0,y:70},5/3),undefined);
  assert.equal(pvThrough({x:200,y:-1},1),undefined);
});

test('pV: произвольная часть ветви в обе стороны, проекция на крутой и пологий участки',()=>{
  for(const gamma of [1,7/5,5/3,3]){
    const arc=pvThrough({x:48,y:144},gamma)!;
    for(const x of [12,48,72,480]){
      const y=144*(48/x)**gamma;
      // Смещение на 2 px по нормали к кривой проецируется в ту же точку.
      const a=gamma*y/x,dy=2/Math.hypot(a,1);
      const end=nearestPvRatio({x:x+a*dy,y:y+dy},arc.diagonal,gamma,identity());
      near(end*arc.diagonal,x);
      const shape={...shapeData('adiabat'),gamma,pv:{...arc,end}};
      const pts=shapePoints(shape,3);
      near(pts[0],48);near(pts[1],144);
      near(pts.at(-3)!,x);near(pts.at(-2)!,y,.001);
      for(let i=0;i<pts.length;i+=3)near(pts[i+1]/144*(pts[i]/48)**gamma,1);
    }
  }
});

test('pV: диагональная ручка растягивает оба конца от нуля, смена γ сохраняет ручку, SVG — редактируемость',async()=>{
  const pv={diagonal:140,start:.6,end:1.7},shape={...shapeData('adiabat'),pv};
  const o={...makeStroke(1,1,290,380,shapePoints(shape,3),'#315ca8'),shape};
  const scaled=rebuildShape(o,{...shape,pv:{...pv,diagonal:210}});
  for(const i of [0,1,o.pts.length-3,o.pts.length-2])near(scaled.pts[i],1.5*o.pts[i],.001);
  const transformed=transformObject(scaled,{a:-.9,b:1,c:.4,d:.8,e:0,f:80},true);
  assert.equal(transformed.kind,'stroke');
  const changed=rebuildShape(transformed,{...transformed.shape!,gamma:7/5});
  assert.equal(changed.shape?.pv?.diagonal,210);
  const start=matApply(matInvert(changed.shape!.frame),changed.pts[0],changed.pts[1]);
  near(start.y,210*.6**(-7/5),.001);
  const data={objects:[changed],grid:{enabled:true,step:24},view:{x:0,y:0,scale:1,rotSteps:0}};
  const raw=JSON.parse(encodeData(data));assert.equal(raw.version,14);
  assert.deepEqual(await nativeSvgData(await encodeSvg(data)),data);
  for(const bad of [0,-1,null,'1']){
    raw.objects[0].shape.pv.start=bad;
    assert.throws(()=>decodeData(JSON.stringify(raw)));
  }
});

test('pV: обе адиабаты замыкают цикл Карно на двух изотермах',()=>{
  const gamma=5/3,hot=192,cold=156;
  for(const x of [120,250]){
    const a=pvPoint(hot,1,x/hot),d=pvThrough(a,gamma)!.diagonal;
    near(pvIntersection(d,gamma,hot,1)!,x);
    const v=pvIntersection(cold,1,d,gamma)!;
    near(v/x,(hot/cold)**(2/(gamma-1)));
    near(pvPoint(cold,1,v/cold).y,pvPoint(d,gamma,v/d).y);
  }
  assert.equal(pvIntersection(cold,1,hot,1),undefined);
});
