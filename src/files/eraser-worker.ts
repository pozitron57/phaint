// Отдельный ленивый Worker: пересечения кривых не задерживают перо и файловые операции.
import init from 'pathkit-wasm';
import wasmBinary from 'pathkit-wasm/bin/pathkit.wasm';
import { cutVector } from '../core/vector-erase.ts';
import type { VectorObj } from '../core/types.ts';

const ready=init({wasmBinary});
self.onmessage=async({data:{id,data}}:MessageEvent<{id:number;data:VectorObj[]}>)=>{
  try {
    const kit=await ready;
    self.postMessage({id,result:data.map(o=>cutVector(kit,o))});
  } catch(error) {
    self.postMessage({id,error:String(error)});
  }
};
