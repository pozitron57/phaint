// PDF разбирается/сжимается в отдельном потоке, не задерживая окно и файловые диалоги.
import { setLanguage } from '../src/core/language.ts';
import { parentPort, workerData } from 'node:worker_threads';
import { optimizePdf } from './pdf-optimize.ts';
import { setImageCodec } from '../src/files/image-zlib.ts';
import deflateBytes from 'libdeflate-wasm/libdeflate.wasm';
setImageCodec(deflateBytes);
setLanguage(workerData);
parentPort!.once('message',async(bytes:Uint8Array)=>{
  try{const result=await optimizePdf(bytes);parentPort!.postMessage({bytes:result},[result.buffer as ArrayBuffer]);}
  catch(error){parentPort!.postMessage({error:String(error)});}
});
