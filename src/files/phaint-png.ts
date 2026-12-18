// Внутренний блок wp1: обрамление PNG со всеми профилями и метаданными,
// вместо данных IDAT — CRC32 строк без фильтра и один кадр WebP Lossless.
// После чтения остальное приложение по-прежнему получает обычный PNG.
import { zlibSync } from 'fflate';
import { t } from '../core/language.ts';
import { base64 } from './binary.ts';
import { crc32,pngRows,readPng } from './png-compression.ts';
import type { PhaintPngCodec } from './phaint.ts';

const LIMIT=8*1024*1024,MIN_PNG=8192;
function invalid():never {throw new Error(t('error.pngDamaged'));}
function dimensions(bytes:Uint8Array) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const w=view.getUint32(16),h=view.getUint32(20);
  if(bytes.length>LIMIT||w*h>16000000||!w||!h||bytes[24]!==8||![2,6].includes(bytes[25]))invalid();
  return {w,h,channels:bytes[25]===6?4:3};
}

// Обычный VP8, анимация, метаданные внутри WebP и неожиданные размеры не
// допускаются. Сверяем размер кадра до выделения памяти декодером.
async function decode(webp:Uint8Array,w:number,h:number,channels:number):Promise<Uint8Array> {
  const v=new DataView(webp.buffer,webp.byteOffset,webp.byteLength);
  if(webp.length<25||v.getUint32(0)!==0x52494646||v.getUint32(4,true)!==webp.length-8||
    v.getUint32(8)!==0x57454250||v.getUint32(12)!==0x5650384c||webp[20]!==0x2f)invalid();
  const size=v.getUint32(16,true),header=v.getUint32(21,true);
  if(20+size+(size&1)!==webp.length||header>>>29||(header&16383)+1!==w||((header>>>14)&16383)+1!==h)invalid();
  const bitmap=await createImageBitmap(new Blob([webp.slice()],{type:'image/webp'}),{colorSpaceConversion:'none'});
  const ctx=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true})!;
  try{
    if(bitmap.width!==w||bitmap.height!==h)invalid();
    ctx.drawImage(bitmap,0,0);
  }finally{bitmap.close();}
  const pixels=ctx.getImageData(0,0,w,h).data;
  const raw=new Uint8Array((w*channels+1)*h);
  for(let y=0,i=0,j=0;y<h;y++){
    j++;
    for(let x=0;x<w;x++){
      if(pixels[i+3]!==255)invalid();
      raw[j++]=pixels[i++];raw[j++]=pixels[i++];raw[j++]=pixels[i++];i++;
      if(channels===4)raw[j++]=255;
    }
  }
  return raw;
}

export const phaintPng:PhaintPngCodec={
  async pack(png){
    if(png.length<MIN_PNG||typeof OffscreenCanvas==='undefined')return;
    const {w,h,channels}=dimensions(png);
    if(png.length>w*h)return;
    const {raw,replace,compressed}=await pngRows(png,true);
    const pixels=new Uint8Array(4*w*h);
    for(let y=0,i=0,j=0;y<h;y++){
      j++;
      for(let x=0;x<w;x++){
        pixels[i++]=raw[j++];pixels[i++]=raw[j++];pixels[i++]=raw[j++];pixels[i++]=255;
        if(channels===4&&raw[j++]!==255)return; // прозрачность — исходный PNG
      }
    }
    const {encodeLossless}=await import('./webp-lossless.ts');
    const webp=await encodeLossless(pixels,w,h);
    if(!webp||webp.length+4>=compressed.length)return;
    const check=await decode(webp,w,h,channels);
    for(let i=0;i<raw.length;i++)if(check[i]!==raw[i])return;
    // Убедимся, что восстановленный PNG укладывается в бюджет контейнера.
    if(raw.length*1.01+png.length-compressed.length+64>LIMIT&&replace(zlibSync(raw,{level:6})).length>LIMIT)return;
    const payload=new Uint8Array(webp.length+4);
    new DataView(payload.buffer).setUint32(0,crc32(raw));
    payload.set(webp,4);
    return replace(payload);
  },
  async unpack(packed,maxBytes=LIMIT){
    const {w,h,channels}=dimensions(packed);
    const {compressed,replace}=readPng(packed,true);
    const expected=new DataView(compressed.buffer).getUint32(0);
    const raw=await decode(compressed.subarray(4),w,h,channels);
    if(crc32(raw)!==expected)invalid();
    const png=replace(zlibSync(raw,{level:6}));
    if(png.length>maxBytes)invalid();
    return png;
  },
};

// Снимок для следующей записи в том же окне. Blob неизменяем и пересылается
// между разными Worker без передачи владения. Не держим объекты холста и строки PNG.
export type PhaintPngCache=ReadonlyMap<string,Blob>;
const CACHE_BYTES=16*1024*1024,CACHE_ENTRIES=256;

// Хешируем именно PNG в документе, включая профиль и DPI. После открытия
// это восстановленный PNG, у которого может отличаться упаковка строк.
async function pngKey(png:Uint8Array):Promise<string> {
  const input=png.buffer instanceof ArrayBuffer
    ?new Uint8Array(png.buffer,png.byteOffset,png.byteLength):new Uint8Array(png);
  return base64(new Uint8Array(await crypto.subtle.digest('SHA-256',input)));
}

export function cachedPhaintPng(previous:PhaintPngCache=new Map(),codec:PhaintPngCodec=phaintPng) {
  const cache=new Map<string,Blob>();
  let remaining=CACHE_BYTES;
  const fits=(packed:Uint8Array)=>cache.size<CACHE_ENTRIES&&packed.length<=remaining;
  const remember=(key:string,packed:Uint8Array,blob?:Blob)=>{
    if(cache.has(key)||!fits(packed))return;
    cache.set(key,blob??new Blob([packed.slice()]));
    remaining-=packed.length;
  };
  const unpack:PhaintPngCodec['unpack']=async(packed,maxBytes)=>{
    // В кэш попадает только проверенный декодером wp1. Непринятый документ
    // не меняет кэш окна, даже если Worker уже успел разобрать часть файла.
    const png=await codec.unpack(packed,maxBytes);
    if(png.length>=MIN_PNG&&packed.length<png.length&&fits(packed))remember(await pngKey(png),packed);
    return png;
  };
  const pack:PhaintPngCodec['pack']=async png=>{
    if(png.length<MIN_PNG||png.length>LIMIT)return;
    const key=await pngKey(png);
    let blob=previous.get(key),packed:Uint8Array|undefined;
    if(blob){
      try{packed=new Uint8Array(await blob.arrayBuffer());}
      catch{blob=undefined;} // Недоступный Blob можно получить заново из PNG.
    }
    packed??=await codec.pack(png);
    if(!packed?.length||packed.length>=png.length)return;
    remember(key,packed,blob);
    return packed;
  };
  return {cache,pack,unpack};
}
