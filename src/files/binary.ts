// В Electron работаем прямо с байтами. Для прежних браузеров и Node остаются btoa/atob.
export function base64(bytes:Uint8Array):string {
  if('toBase64' in bytes&&typeof bytes.toBase64==='function')return bytes.toBase64();
  let raw='';for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(raw);
}
export function fromBase64(value:string):Uint8Array<ArrayBuffer> {
  if('fromBase64' in Uint8Array&&typeof Uint8Array.fromBase64==='function')return Uint8Array.fromBase64(value);
  const raw=atob(value),bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  return bytes;
}
export const imageTypes:Record<string,string>={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',bmp:'image/bmp'};
