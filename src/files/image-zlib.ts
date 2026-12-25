// Общий Deflate для Phaint, SVGZ, палитр SVG/PDF и путей PDF. Бинарный модуль встроен только в
// два Worker. При отказе WebAssembly остаётся штатный кодировщик платформы.
import { gzip, initSync, isReady, zlib } from 'libdeflate-wasm';

let binary:Uint8Array<ArrayBuffer>|undefined;
export function setImageCodec(bytes:Uint8Array<ArrayBuffer>):void {binary=bytes;}

function ready(length:number):boolean {
  if(!binary||length<4096||length>16_016_000)return false;
  if(!isReady())initSync(binary);
  return true;
}

export async function svgGzip(blob:Blob):Promise<Uint8Array|undefined> {
  try{
    if(ready(blob.size))return gzip(new Uint8Array(await blob.arrayBuffer()),9);
  }catch{binary=undefined;}
}

function compress(bytes:Uint8Array,level:number):Uint8Array|undefined {
  try{
    if(ready(bytes.length))return zlib(bytes,level);
  }catch{binary=undefined;return;}
}

export function imageZlib(rows:Uint8Array):Uint8Array|undefined {
  // Уровень 11 экономит ещё около 10 % на тексте. На больших растрах
  // ограничиваем время подбора совпадений.
  return compress(rows,rows.length<=4_000_000?11:9);
}

/** В длинных списках координат короткого поиска совпадений достаточно. */
export function pdfPathZlib(bytes:Uint8Array):Uint8Array|undefined {
  return compress(bytes,6);
}
