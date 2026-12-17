// .phaint v1, little-endian. «PHAINT», u16 версии, три u32 (байты JSON, число троек,
// байты zlib). В одном потоке zlib — UTF-8 JSON и 12 общих байтовых плоскостей.
// Далее идут картинки в порядке объектов, исходный PDF и SHA-256 всех предыдущих байтов.
import { t } from '../core/language.ts';
import { base64 } from './binary.ts';
import { MAX_FILE_BYTES, phaintManifest, readDocument, type DocumentData } from './codec.ts';
import { readInkPlanes, writeInkPlanes } from './ink-points.ts';

const MAGIC=new TextEncoder().encode('PHAINT'),VERSION=1,HEADER=20,HASH=32;
const MAX_PNG=8*1024*1024;
const MIME=/^data:image\/(png|jpeg|webp);base64,/;
const b64Length=(n:number)=>4*Math.ceil(n/3);

/** wp1 хранит PNG с обратимым сжатием пикселей и исходными вспомогательными блоками. */
export interface PhaintPngCodec {
  pack(png:Uint8Array):Promise<Uint8Array|undefined>;
  unpack(packed:Uint8Array,maxBytes?:number):Promise<Uint8Array>;
}
type Manifest=Record<string,unknown>&{objects:Record<string,unknown>[];pdf?:{name:string;data:unknown}};
interface Asset {type:string;size:number}

function damaged():never {throw new Error(t('error.documentDamaged'));}
function limit(bytes:number):void {
  if(bytes>MAX_FILE_BYTES)throw new Error(t('error.documentSize'));
}
function view(bytes:Uint8Array):Uint8Array<ArrayBuffer> {
  return bytes.buffer instanceof ArrayBuffer
    ? new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength) : new Uint8Array(bytes);
}
async function digest(bytes:Uint8Array):Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256',view(bytes)));
}
function binary(source:string):Uint8Array {
  limit(source.length);
  const raw=atob(source);
  if(!raw.length)damaged();
  const bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  return bytes;
}

export async function encodePhaint(data:DocumentData,png?:PhaintPngCodec):Promise<Uint8Array<ArrayBuffer>> {
  if(data.objects.length>500000)throw new Error(t('error.objectList'));
  const manifest:Manifest=phaintManifest(data);
  const assets:{info:Asset;bytes:Uint8Array}[]=[];
  let samples=0,budget=0;
  const detach=(type:string,source:string):Asset=>{
    const bytes=binary(source),info={type,size:bytes.length};
    budget+=b64Length(bytes.length);limit(budget);
    assets.push({info,bytes});
    return info;
  };
  for(const item of manifest.objects){
    if(item.kind==='stroke'){
      const count=item.pts as number;
      if(!Number.isInteger(count)||count<=0)damaged();
      samples+=count;
    }else if(item.kind==='image'&&typeof item.source==='string'){
      const match=MIME.exec(item.source);
      if(!match)throw new Error(t('error.image'));
      item.source=detach(match[1],item.source.slice(match[0].length));
    }
  }
  if(data.pdf)manifest.pdf={name:data.pdf.name,data:detach('pdf',data.pdf.data)};
  const json=()=>new TextEncoder().encode(JSON.stringify(manifest));
  let fields=json();
  // Тот же бюджет, что у decodeData: по 16 символов base64 на тройку, каждый
  // общий растр только один раз. После восстановления PNG его размер может вырасти.
  budget+=fields.length+samples*16;limit(budget);
  if(png){
    let replaced=false;
    for(const asset of assets){
      const {info,bytes}=asset;
      if(info.type!=='png'||bytes.length>MAX_PNG)continue;
      const reserve=b64Length(MAX_PNG)-b64Length(bytes.length);
      if(budget+reserve>MAX_FILE_BYTES)continue;
      let candidate:Uint8Array|undefined;
      try{candidate=await png.pack(bytes);}catch{continue;}
      if(!candidate?.length||candidate.length>=bytes.length)continue;
      asset.bytes=candidate;info.type='wp1';info.size=candidate.length;
      budget+=reserve;replaced=true;
    }
    if(replaced)fields=json();
  }
  const planes=new Uint8Array(samples*12);
  let offset=0;
  for(const o of data.objects)if(o.kind==='stroke'){
    writeInkPlanes(o.pts,planes,offset);offset+=o.pts.length/3;
  }
  const stream=new Blob([fields,planes]).stream().pipeThrough(new CompressionStream('deflate'));
  const packed=new Uint8Array(await new Response(stream).arrayBuffer());
  const length=HEADER+packed.length+assets.reduce((n,a)=>n+a.bytes.length,0)+HASH;
  limit(length);
  const result=new Uint8Array(length),header=new DataView(result.buffer);
  result.set(MAGIC);header.setUint16(6,VERSION,true);header.setUint32(8,fields.length,true);
  header.setUint32(12,samples,true);header.setUint32(16,packed.length,true);
  result.set(packed,HEADER);
  let at=HEADER+packed.length;
  for(const asset of assets){result.set(asset.bytes,at);at+=asset.bytes.length;}
  result.set(await digest(result.subarray(0,at)),at);
  return result;
}

/** Не даём повреждённому потоку распаковаться за пределы заявленного размера. */
async function inflate(bytes:Uint8Array,length:number):Promise<Uint8Array> {
  const out=new Uint8Array(length);
  const reader=new Blob([view(bytes)]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  let at=0;
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    if(at+value.length>length){await reader.cancel();damaged();}
    out.set(value,at);at+=value.length;
  }
  if(at!==length)damaged();
  return out;
}

export async function decodePhaint(bytes:Uint8Array,png?:PhaintPngCodec):Promise<DocumentData> {
  limit(bytes.length);
  if(bytes.length<HEADER+HASH||!MAGIC.every((v,i)=>bytes[i]===v))damaged();
  const header=new DataView(bytes.buffer,bytes.byteOffset,HEADER);
  if(header.getUint16(6,true)!==VERSION)throw new Error(t('error.documentVersion'));
  const jsonSize=header.getUint32(8,true),samples=header.getUint32(12,true),packed=header.getUint32(16,true);
  let budget=jsonSize+samples*16,at=HEADER+packed;
  limit(budget);
  const end=bytes.length-HASH;
  if(!jsonSize||!packed||at>end)damaged();
  const checksum=await digest(bytes.subarray(0,end));
  if(!checksum.every((v,i)=>v===bytes[end+i]))damaged();
  let raw:Manifest,planes:Uint8Array;
  try{
    const block=await inflate(bytes.subarray(HEADER,at),jsonSize+samples*12);
    raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(block.subarray(0,jsonSize)));
    planes=block.subarray(jsonSize);
  }catch{damaged();}
  if(!raw||!Array.isArray(raw.objects)||raw.objects.length>500000)damaged();
  const restore=async(field:unknown,pdf=false):Promise<string>=>{
    if(!field||typeof field!=='object')damaged();
    const {size,type}=field as Asset;
    if(!Number.isInteger(size)||size<=0||at+size>end)damaged();
    if(pdf?type!=='pdf':!['png','jpeg','webp','wp1'].includes(type))damaged();
    let image=bytes.subarray(at,at+size);at+=size;
    if(type==='wp1'){
      if(!png||size>MAX_PNG)damaged();
      const max=Math.min(MAX_PNG,3*Math.floor((MAX_FILE_BYTES-budget)/4));
      try{image=await png.unpack(image,max);}catch{damaged();}
      if(!image?.length||image.length>max)damaged();
    }
    budget+=b64Length(image.length);limit(budget);
    return pdf?base64(image):'data:image/'+(type==='wp1'?'png':type)+';base64,'+base64(image);
  };
  let offset=0;
  for(const item of raw.objects){
    if(!item||typeof item!=='object')damaged();
    if(item.kind==='stroke'){
      const count=item.pts;
      if(typeof count!=='number'||!Number.isInteger(count)||count<1||offset+count>samples)damaged();
      item.pts=readInkPlanes(planes,offset,count);offset+=count;
    }else if(item.kind==='image'){
      if(item.imageRef===undefined)item.source=await restore(item.source);
      else if(item.source!==undefined)damaged();
    }
  }
  if(raw.pdf)raw.pdf.data=await restore(raw.pdf.data,true);
  if(at!==end||offset!==samples)damaged();
  return readDocument(raw);
}
