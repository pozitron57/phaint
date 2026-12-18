// SVGZ — стандартный gzip с тем же SVG внутри. Проверяем размер и контрольную
// сумму до разбора XML, в том числе у файлов с неверной длиной в конце gzip.
import { t } from '../core/language.ts';
import { MAX_FILE_BYTES } from './codec.ts';
import { svgGzip } from './image-zlib.ts';

export async function encodeSvgz(text:string,codec:'compact'|'platform'='compact'):Promise<Uint8Array> {
  const blob=new Blob([text]);
  if(blob.size>MAX_FILE_BYTES)throw new Error(t('error.svgTooLarge'));
  if(codec==='compact'){
    const packed=await svgGzip(blob);
    if(packed)return packed;
  }
  const compressed=blob.stream().pipeThrough(new CompressionStream('gzip'));
  const bytes=new Uint8Array(await new Response(compressed).arrayBuffer());
  if(bytes.length>MAX_FILE_BYTES)throw new Error(t('error.fileTooLarge'));
  return bytes;
}

export async function decodeSvgz(bytes:Uint8Array,limit=MAX_FILE_BYTES):Promise<string> {
  if(bytes.length>MAX_FILE_BYTES)throw new Error(t('error.fileTooLarge'));
  const stream=new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip'));
  const reader=stream.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
  let total=0;
  const parts:string[]=[];
  try{
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      total+=value.byteLength;
      if(total>limit){await reader.cancel();break;}
      parts.push(decoder.decode(value,{stream:true}));
    }
    parts.push(decoder.decode());
  }catch{throw new Error(t('error.svgzDamaged'));}
  if(total>limit)throw new Error(t('error.svgTooLarge'));
  return parts.join('');
}
