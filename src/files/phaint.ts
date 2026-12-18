// .phaint v2/v3, little-endian. «PHAINT», u16 версии, четыре u32 (байты JSON, число троек,
// байты zlib, число штрихов). Один поток zlib — UTF-8 JSON, колонки штрихов и точки.
// Далее идут картинки в порядке объектов, исходный PDF и SHA-256 всех предыдущих байтов.
import { t } from '../core/language.ts';
import { base64, fromBase64 } from './binary.ts';
import { MAX_FILE_BYTES, phaintManifest, readDocument, type DocumentData } from './codec.ts';
import { imageZlib } from './image-zlib.ts';
import { readStrokes, writeStrokes, strokeFields, STROKE_BYTES, SAMPLE_BYTES } from './phaint-ink.ts';

const MAGIC=new TextEncoder().encode('PHAINT'),HEADER=24,HASH=32;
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
  const bytes=fromBase64(source);
  if(!bytes.length)damaged();
  return bytes;
}

export async function encodePhaint(data:DocumentData,png?:PhaintPngCodec):Promise<Uint8Array<ArrayBuffer>> {
  if(data.objects.length>500000)throw new Error(t('error.objectList'));
  const manifest:Manifest=phaintManifest(data);
  let version=2;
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
    }else if(item.kind==='image'&&item.pdfPage!==undefined){
      // v3 восстанавливает растровые подложки из единственного исходного PDF.
      if(!data.pdf)damaged();
      version=3;
    }else if(item.kind==='image'&&typeof item.source==='string'){
      const match=MIME.exec(item.source);
      if(!match)throw new Error(t('error.image'));
      item.source=detach(match[1],item.source.slice(match[0].length));
    }
  }
  if(data.pdf)manifest.pdf={name:data.pdf.name,data:detach('pdf',data.pdf.data)};
  const strokes=data.objects.filter(o=>o.kind==='stroke');
  const fieldsOnly={...manifest,objects:strokeFields(manifest.objects)};
  const json=()=>new TextEncoder().encode(JSON.stringify(fieldsOnly));
  let fields=json();
  // Тот же бюджет, что у decodeData: по 16 символов base64 на тройку, каждый
  // общий растр только один раз. После восстановления PNG его размер может вырасти.
  budget+=fields.length+strokes.length*STROKE_BYTES+samples*16;limit(budget);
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
  const block=new Uint8Array(fields.length+strokes.length*STROKE_BYTES+samples*SAMPLE_BYTES);
  block.set(fields);
  writeStrokes(strokes,block.subarray(fields.length));
  // В Worker переиспользуем libdeflate из кодека картинок. Для очень больших
  // блоков, а также без WASM, остаётся стандартный поток zlib.
  let packed=imageZlib(block);
  if(!packed){
    const stream=new Blob([block]).stream().pipeThrough(new CompressionStream('deflate'));
    packed=new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const length=HEADER+packed.length+assets.reduce((n,a)=>n+a.bytes.length,0)+HASH;
  limit(length);
  const result=new Uint8Array(length),header=new DataView(result.buffer);
  result.set(MAGIC);header.setUint16(6,version,true);header.setUint32(8,fields.length,true);
  header.setUint32(12,samples,true);header.setUint32(16,packed.length,true);header.setUint32(20,strokes.length,true);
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
  const version=header.getUint16(6,true);
  if(version===1)throw new Error(t('error.phaintV1'));
  if(version!==2&&version!==3)throw new Error(t('error.documentVersion'));
  const jsonSize=header.getUint32(8,true),samples=header.getUint32(12,true),packed=header.getUint32(16,true);
  const strokes=header.getUint32(20,true),metadata=jsonSize+strokes*STROKE_BYTES;
  if(strokes>500000||strokes>samples||(!strokes&&samples))damaged();
  let budget=metadata+samples*16,at=HEADER+packed;
  limit(budget);
  const end=bytes.length-HASH;
  if(!jsonSize||!packed||at>end)damaged();
  const checksum=await digest(bytes.subarray(0,end));
  if(!checksum.every((v,i)=>v===bytes[end+i]))damaged();
  let raw:Manifest;
  try{
    const block=await inflate(bytes.subarray(HEADER,at),metadata+samples*SAMPLE_BYTES);
    raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(block.subarray(0,jsonSize)));
    if(!raw||!Array.isArray(raw.objects)||raw.objects.length>500000||raw.objects.length<strokes)damaged();
    raw.objects=readStrokes(raw.objects,strokes,block.subarray(jsonSize));
  }catch{damaged();}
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
  for(const item of raw.objects){
    if(item.kind==='image'){
      if(version===3&&item.pdfPage!==undefined){
        if(!raw.pdf||item.source!==undefined||item.imageRef!==undefined)damaged();
        continue;
      }
      if(item.imageRef===undefined)item.source=await restore(item.source);
      else if(item.source!==undefined)damaged();
    }
  }
  if(raw.pdf)raw.pdf.data=await restore(raw.pdf.data,true);
  if(at!==end)damaged();
  return readDocument(raw,version===3);
}
