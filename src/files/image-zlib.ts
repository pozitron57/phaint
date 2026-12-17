// Одинаковый Deflate для палитр SVG и PDF. Бинарный модуль встроен только в
// два Worker. При отказе WebAssembly остаётся штатный кодировщик платформы.
import { initSync, isReady, zlib } from 'libdeflate-wasm';

let binary:Uint8Array<ArrayBuffer>|undefined;
export function setImageCodec(bytes:Uint8Array<ArrayBuffer>):void {binary=bytes;}

export function imageZlib(rows:Uint8Array):Uint8Array|undefined {
  if(!binary||rows.length<4096||rows.length>16_016_000)return;
  try{
    if(!isReady())initSync(binary);
    // Уровень 11 экономит ещё около 10 % на тексте. На больших растрах
    // ограничиваем время подбора совпадений.
    return zlib(rows,rows.length<=4_000_000?11:9);
  }catch{binary=undefined;return;}
}
