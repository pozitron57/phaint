// Только кодирование сырых RGBA. Отдельный модуль загружается в Worker по
// требованию. Встроенный WASM не требует сети и работает внутри app.asar.
import init from '@jsquash/webp/codec/enc/webp_enc.js';
import { defaultOptions } from '@jsquash/webp/meta.js';
import wasmBinary from '@jsquash/webp/codec/enc/webp_enc.wasm';

const config={noInitialRun:true,wasmBinary};
const encoder=init(config);
export async function encodeLossless(pixels:Uint8Array<ArrayBuffer>,w:number,h:number):Promise<Uint8Array|null> {
  const codec=await encoder;
  return codec.encode(pixels,w,h,{...defaultOptions,quality:100,lossless:1,exact:1,method:4});
}
