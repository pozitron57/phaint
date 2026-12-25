// Фоновая сериализация. Снимки приходят небольшими пачками, SVG уходит порциями с подтверждением
// записи: большой документ не копируется целиком в UI-поток и не заполняет очередь сообщений.
import { isLanguage, setLanguage } from '../core/language.ts';
import { decodeData, encodeData, nativeSvgData, type DocumentData } from './codec.ts';
import { recompressPng } from './png-compression.ts';
import { serializeSvg } from './svg-export.ts';
import type { IndexedInk } from './ink-cache.ts';
import { prepareExportImages } from './export-images.ts';
import { utf8Size } from './file-stats.ts';
import { encodeSvgz,decodeSvgz } from './svgz.ts';
import { encodePhaint,decodePhaint } from './phaint.ts';
import { cachedPhaintPng, phaintPng, type PhaintPngCache } from './phaint-png.ts';
import { setImageCodec } from './image-zlib.ts';
import { inkSamplePaths } from './ink-sample.ts';
import { ExportEstimator } from './vector-estimate.ts';
import { rasterEstimator } from './raster-estimate.ts';
import type { ExportChoice } from './export.ts';
import type { VectorOptions } from './export-options.ts';
import deflateBytes from 'libdeflate-wasm/libdeflate.wasm';

setImageCodec(deflateBytes);

interface Job { id: number; kind: string; data: DocumentData; stream: boolean }
const jobs = new Map<number, Job>();
let estimator:ExportEstimator|undefined;
let raster:ReturnType<typeof rasterEstimator>|undefined;
const acknowledgements = new Map<number, { resolve(): void; reject(error: Error): void }>();
async function run(id: number, kind: string, data: unknown, stream = false, ink?:IndexedInk): Promise<void> {
  try {
    const svgForFile=async(doc:DocumentData,editable:boolean)=>{
      const before=ink?.size;
      const result=await serializeSvg(doc,editable,ink);
      if(ink&&ink.size!==before)self.postMessage({id,ink});
      return result;
    };
    if(kind==='ink-preview'){
      self.postMessage({id,result:inkSamplePaths(data as VectorOptions)});return;
    }
    if(kind==='estimate-start'){
      estimator=new ExportEstimator(data as DocumentData);
      raster=rasterEstimator(data as DocumentData);
      self.postMessage({id});return;
    }
    if(kind==='estimate-original'){
      self.postMessage({id,result:await estimator!.original()});return;
    }
    if(kind==='estimate-vector'){
      self.postMessage({id,result:await estimator!.vector(data as ExportChoice)});return;
    }
    if(kind==='estimate-bitmaps'){
      raster!.setBitmaps(data as Map<number,ImageBitmap>);
      self.postMessage({id});return;
    }
    if(kind==='estimate-raster'){
      self.postMessage({id,result:await raster!.estimate(data as ExportChoice)});return;
    }
    if(kind==='image-preview'){
      const {objects,imageLayers}=await prepareExportImages(data as DocumentData);
      const image=objects[0];
      if(image.kind!=='image')throw new Error('image-preview');
      self.postMessage({id,result:imageLayers?.get(image.id)??image.source});
      return;
    }
    if(kind==='open-phaint'){
      const png=cachedPhaintPng(),doc=await decodePhaint(data as Uint8Array,png);
      self.postMessage({id,result:{...doc,pngCache:png.cache}});return;
    }
    if(kind==='open-svgz'){
      self.postMessage({id,result:await decodeSvgz(data as Uint8Array)});return;
    }
    if(kind==='phaint'||kind==='svgz'){
      const {pngCache,...doc}=data as DocumentData & {pngCache?:PhaintPngCache};
      const svg=kind==='svgz'?await svgForFile(doc,true):undefined;
      const png=pngCache?cachedPhaintPng(pngCache):undefined;
      const bytes=svg?await encodeSvgz(svg.text):await encodePhaint(doc,png??phaintPng);
      self.postMessage({id,result:{bytes,processing:svg?.processing,pngCache:png?.cache}},{transfer:[bytes.buffer]});return;
    }
    if(kind==='pdf-pages'){
      const {readPdfArtwork}=await import('./pdf-svg.ts');
      self.postMessage({id,result:readPdfArtwork(data as Uint8Array)});return;
    }
    if(kind==='png'){
      const {bytes,level}=data as {bytes:Uint8Array;level:number},result=recompressPng(bytes,level);
      self.postMessage({id,result},{transfer:[result.buffer]});return;
    }
    if (stream) {
      const result = kind === 'svg' ? await svgForFile(data as DocumentData,true) : {text:encodeData(data as DocumentData)};
      const {text}=result,encoder = new TextEncoder();let bytes=0;
      for (let at = 0; at < text.length;) {
        let end = Math.min(at + 128 * 1024, text.length);
        // Не разрывать суррогатную пару между порциями UTF-8 (например, символ в тексте SVG).
        const last = text.charCodeAt(end - 1);
        if (end < text.length && last >= 0xd800 && last <= 0xdbff) end--;
        const chunk = encoder.encode(text.slice(at, end));
        bytes+=chunk.byteLength;
        await new Promise<void>((resolve, reject) => {
          acknowledgements.set(id, { resolve, reject });
          self.postMessage({ id, chunk }, { transfer: [chunk.buffer] });
        });
        at = end;
      }
      self.postMessage({ id, result:kind==='svg'?{bytes,processing:result.processing}:null });
    } else {
      if(kind==='svg-file'){
        const {text,processing}=await svgForFile(data as DocumentData,true);
        self.postMessage({id,result:{text,stats:{bytes:utf8Size(text),processing}}});return;
      }
      const result = kind === 'svg' ? (await svgForFile(data as DocumentData,true)).text
        : kind === 'visual' ? (await svgForFile(data as DocumentData,false)).text
        : kind === 'recovery' ? encodeData(data as DocumentData)
        : kind === 'decode' ? decodeData(data as string)
        : await nativeSvgData(data as string);
      self.postMessage({ id, result });
    }
  } catch (error) { self.postMessage({ id, error: error instanceof Error ? error.message : String(error) }); }
}
self.onmessage = (event: MessageEvent) => {
  if(isLanguage(event.data.language))setLanguage(event.data.language);
  const { id, kind, data, phase, stream, error } = event.data;
  if (phase === 'ack') {
    const ack = acknowledgements.get(id); acknowledgements.delete(id);
    if (error) ack?.reject(new Error(error)); else ack?.resolve();
  } else if (phase === 'start') jobs.set(id, { id, kind, stream, data: { ...data, objects: [] } });
  else if (phase === 'append') jobs.get(id)?.data.objects.push(...data);
  else if (phase === 'end') {
    const job = jobs.get(id); jobs.delete(id);
    if (job) void run(id, job.kind, job.data, job.stream, event.data.ink);
  } else void run(id, kind, data, stream, event.data.ink);
};
