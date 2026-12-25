// Порядок выдачи независимых пакетов не должен менять запись листа.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DocumentData } from '../src/files/codec.ts';
import { InkCache, type IndexedInk } from '../src/files/ink-cache.ts';
import { inkExporter, type InkPath } from '../src/files/ink-export.ts';
import { prepareInk, type InkBatch } from '../src/files/ink-parallel.ts';
import { inkSample } from '../src/files/ink-sample.ts';
import { serializeSvg } from '../src/files/svg-export.ts';
import { loopsToSvg } from '../src/files/svg-path.ts';

const options={quality:'maximum',editable:false,inkMode:'pressure',inkTolerance:.12} as const;
const strokes=Array.from({length:210},(_,i)=>({
  ...inkSample[i%inkSample.length],id:i+1,z:210-i,groups:['g'+Math.floor(i/20)],
  ...(i%6===0?{nibAngle:.48,nibAspect:.2}:{}),
  ...(i%11===0?{opacity:.62}:{}),
  ...(i%13===0?{clip:[{x:-20,y:-10},{x:60,y:0},{x:0,y:30}]}:{}),
  ...(i%23===0?{dash:{length:8,gap:4,round:true}}:{}),
}));
const sheet:DocumentData={objects:strokes,grid:{enabled:false,step:30},view:{x:0,y:0,scale:1,rotSteps:0},exportOptions:options};

test('при другой очередности пакетов и отказе Worker получается тот же SVG',async()=>{
  const globals=['Worker','navigator'].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)] as const);
  let created=0,closed=0,fail=false;
  class BatchWorker {
    index=++created;
    onmessage!:(event:{data:InkPath[]})=>void;
    onerror!:(event:Event)=>void;
    postMessage({strokes,options,scale}:InkBatch){
      if(fail){queueMicrotask(()=>this.onerror(new Event('error')));return;}
      const send=()=>this.onmessage({data:strokes.map(inkExporter(options,scale,loopsToSvg))});
      if(this.index===1)setTimeout(send,0);
      else queueMicrotask(send);
    }
    terminate(){closed++;}
  }
  try{
    Object.defineProperty(globalThis,'Worker',{configurable:true,value:undefined});
    const reference=await serializeSvg(sheet,true);
    Object.defineProperty(globalThis,'navigator',{configurable:true,value:{hardwareConcurrency:8}});
    Object.defineProperty(globalThis,'Worker',{configurable:true,value:BatchWorker});
    const cache:IndexedInk=new Map();
    assert.deepEqual(await serializeSvg(sheet,true,cache),reference);
    assert.ok(created>=2);assert.equal(closed,created);
    assert.equal(cache.size,strokes.filter(o=>!o.dash).length);
    const first=created;
    assert.deepEqual(await serializeSvg(sheet,true,cache),reference);
    const one=strokes[1];
    const subset=await prepareInk({...sheet,objects:[one]},new Map([[0,cache.get(1)!]]));
    assert.equal(subset?.get(one),cache.get(1));
    assert.equal(await prepareInk({...sheet,exportOptions:{...options,inkTolerance:0}}),undefined);
    const huge={...one,pts:new Float32Array(3*500001)};
    assert.equal(await prepareInk({...sheet,objects:[...strokes,huge]},cache),undefined);
    assert.equal(created,first);
    fail=true;
    const failed:IndexedInk=new Map();
    assert.deepEqual(await serializeSvg(sheet,true,failed),reference);
    assert.ok(created>first);assert.equal(closed,created);assert.equal(failed.size,0);
  }finally{
    for(const [name,descriptor] of globals){
      if(descriptor)Object.defineProperty(globalThis,name,descriptor);
      else Reflect.deleteProperty(globalThis,name);
    }
  }
});

test('кэш учитывает сам объект, масштаб области и параметры рукописи',()=>{
  const cache=new InkCache(),one=strokes[1];
  const path=inkExporter({...options,inkWidth:2.9},1,loopsToSvg)(one);
  cache.remember(sheet,new Map([[1,path]]));
  assert.deepEqual(cache.lookup({...sheet,objects:[{...one},one]}),new Map([[1,path]]));
  assert.equal(cache.lookup({...sheet,pdfPaper:[]}),undefined);
  for(const changes of [{inkTolerance:.11},{inkWidth:5},{inkMode:'uniform' as const}]){
    assert.equal(cache.lookup({...sheet,exportOptions:{...options,...changes}})?.size,0);
  }
  const area={bounds:one.bbox,width:200,height:200,matrix:{a:2,b:0,c:0,d:2,e:0,f:0}};
  assert.equal(cache.lookup({...sheet,exportArea:area})?.size,0);
});
