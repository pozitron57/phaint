// Проверяем именно размер всей копии и отличие сжатого префикса от точного остатка.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inkSample } from '../src/files/ink-sample.ts';
import { inkFitBudget } from '../src/files/ink-export.ts';
import { defaultExportSettings, exportDraft } from '../src/files/export-options.ts';
import { ExportEstimator } from '../src/files/vector-estimate.ts';
import { serializeSvg } from '../src/files/svg-export.ts';
import { encodeSvgz } from '../src/files/svgz.ts';
import type { DocumentData } from '../src/files/codec.ts';

const data:DocumentData={objects:inkSample,view:{x:0,y:0,scale:1,rotSteps:0},grid:{enabled:true,save:true,step:30}};
const draft=()=>({...exportDraft(defaultExportSettings()),format:'svg' as const,svgVersion:'1.1' as const});

test('оценка SVG и SVGZ на небольшом рисунке близка к записи тем же кодеком',async()=>{
  const choice=draft(),estimate=new ExportEstimator(data);
  const {text}=await serializeSvg({...data,svgVersion:choice.svgVersion,exportOptions:choice.svg},true);
  assert.equal(await estimate.vector(choice),Buffer.byteLength(text));
  choice.svg.gzip=true;
  const compressed=(await encodeSvgz(text)).length;
  assert.ok(Math.abs((await estimate.vector(choice))/compressed-1)<.1);
});

test('после 500 000 точек допуск уже не уменьшает дополнительные штрихи',async()=>{
  const fits=inkFitBudget();
  assert.ok(!fits(8193));
  for(let i=0;i<100;i++)assert.ok(fits(5000));
  assert.ok(!fits(1));
  const stroke=inkSample.reduce((a,b)=>a.pts.length>b.pts.length?a:b);
  const limit=Math.floor(500000/(stroke.pts.length/3));
  const objects=Array.from({length:2*limit},(_,i)=>({...stroke,z:i,id:i+1}));
  const estimate=new ExportEstimator({...data,objects}),choice=draft();
  const first=new ExportEstimator({...data,objects:objects.slice(0,limit)});
  choice.svg.inkTolerance=0;
  const precise=await estimate.vector(choice),prefix=await first.vector(choice);
  choice.svg.inkTolerance=1.5;
  const whole=precise-await estimate.vector(choice),part=prefix-await first.vector(choice);
  assert.ok(part>0&&Math.abs(whole-part)<=2);
});
