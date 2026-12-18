// PNG в Worker. Экспорт всего холста меняет только уровень zlib. Для отдельных
// скриншотов доступны фильтры без потерь, цветная палитра и однобитная запись.
import { t } from '../core/language.ts';
import {unzlibSync,zlibSync} from 'fflate';
import { imageZlib } from './image-zlib.ts';
import { screenshotPalette } from './screenshot-palette.ts';

const signature=[137,80,78,71,13,10,26,10];
const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
export function crc32(bytes:Uint8Array):number {let crc=0xffffffff;for(const byte of bytes)crc=crcTable[(crc^byte)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;}
function pngChunk(type:string,data:Uint8Array):Uint8Array {
  const chunk=new Uint8Array(data.length+12),view=new DataView(chunk.buffer);
  view.setUint32(0,data.length);
  for(let i=0;i<4;i++)chunk[i+4]=type.charCodeAt(i);
  chunk.set(data,8);view.setUint32(chunk.length-4,crc32(chunk.subarray(4,-4)));
  return chunk;
}

export function readPng(bytes:Uint8Array,strict=false) {
  if(!signature.every((b,i)=>bytes[i]===b))throw new Error(t('error.pngDamaged'));
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),chunks:Array<{type:string;start:number;end:number}>=[],idats:Uint8Array[]=[];
  let total=0,expected=0,finished=false;
  for(let at=8;at<bytes.length;){
    if(at+12>bytes.length)throw new Error(t('error.pngDamaged'));
    const length=view.getUint32(at),end=at+length+12;if(end>bytes.length)throw new Error(t('error.pngDamaged'));
    const type=String.fromCharCode(...bytes.subarray(at+4,at+8));
    if(strict&&((at===8)!==(type==='IHDR')||type==='acTL'||type==='fcTL'||type==='fdAT'||
      view.getUint32(end-4)!==crc32(bytes.subarray(at+4,end-4))))throw new Error(t('error.pngDamaged'));
    chunks.push({type,start:at,end});
    if(type==='IHDR'){
      const w=view.getUint32(at+8),h=view.getUint32(at+12),depth=bytes[at+16],color=bytes[at+17];
      const channels=({0:1,2:3,3:1,4:2,6:4} as Record<number,number>)[color];
      if(length!==13||w<1||h<1||w>12000||h>12000||w*h>24000000||!channels||![1,2,4,8,16].includes(depth)||bytes[at+20]!==0)throw new Error(t('error.pngFormat'));
      expected=h*(1+Math.ceil(w*channels*depth/8));
    }
    if(type==='IDAT'){const data=bytes.subarray(at+8,end-4);idats.push(data);total+=data.length;}
    if(type==='IEND'){finished=end===bytes.length;break;}at=end;
  }
  if(!finished||!expected||!idats.length||expected>192012000)throw new Error(t('error.pngDamaged'));
  const compressed=new Uint8Array(total);let at=0;for(const data of idats){compressed.set(data,at);at+=data.length;}
  const replace=(packed:Uint8Array)=>{
    const chunk=pngChunk('IDAT',packed),result=new Uint8Array(bytes.length-total-idats.length*12+chunk.length);
    result.set(signature);let at=8,added=false;
    for(const c of chunks){
      if(c.type==='IDAT'){if(added)continue;result.set(chunk,at);at+=chunk.length;added=true;}
      else{result.set(bytes.subarray(c.start,c.end),at);at+=c.end-c.start;}
    }
    return result;
  };
  return {compressed,expected,replace};
}

export function recompressPng(bytes:Uint8Array,level:number):Uint8Array {
  if(!Number.isInteger(level)||level<0||level>9)throw new Error(t('error.pngLevel'));
  const {compressed,expected,replace}=readPng(bytes);
  const raw=unzlibSync(compressed,{out:new Uint8Array(expected)});
  if(raw.length!==expected)throw new Error(t('error.pngLength'));
  return replace(zlibSync(raw,{level:level as 0|1|2|3|4|5|6|7|8|9}));
}

function paeth(left:number,above:number,corner:number):number {
  const a=Math.abs(above-corner),b=Math.abs(left-corner),c=Math.abs(left+above-2*corner);
  return a<=b&&a<=c?left:b<=c?above:corner;
}

/** Сырые строки с фильтром 0. Не отрисовываем PNG на Canvas, чтобы избежать
 * преобразования цветов P3 в sRGB и округления полупрозрачных пикселей. */
export async function pngRows(bytes:Uint8Array,strict=false) {
  const {compressed,expected,replace}=readPng(bytes,strict);
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const w=view.getUint32(16),h=view.getUint32(20),channels=bytes[25]===6?4:3,stride=w*channels+1;
  if(bytes[24]!==8||![2,6].includes(bytes[25])||expected!==stride*h)throw new Error(t('error.pngFormat'));
  // Поток проверяет контрольную сумму zlib. Размер вывода ограничиваем до распаковки.
  const reader=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const raw=new Uint8Array(expected);let pos=0;
  for(;;){
    const {value,done}=await reader.read();if(done)break;
    if(pos+value.length>expected){await reader.cancel();throw new Error(t('error.pngLength'));}
    raw.set(value,pos);pos+=value.length;
  }
  if(pos!==expected)throw new Error(t('error.pngLength'));
  let changed=false;
  for(let start=0;start<expected;start+=stride){
    const filter=raw[start];if(!filter)continue;
    if(filter>4)throw new Error(t('error.pngFormat'));
    changed=true;raw[start]=0;
    for(let i=start+1;i<start+stride;i++){
      const left=i>start+channels?raw[i-channels]:0,above=start?raw[i-stride]:0;
      const corner=start&&i>start+channels?raw[i-stride-channels]:0;
      raw[i]+=filter===1?left:filter===2?above:filter===3?(left+above)>>1:paeth(left,above,corner);
    }
  }
  return {raw,w,h,channels,changed,compressed,replace};
}

/** На скриншотах целые буквы хорошо повторяются без предсказания по соседним
 * строкам. Цветовой профиль, DPI, альфа и прочие блоки остаются байт в байт. */
export async function compactEmbeddedPng(bytes:Uint8Array):Promise<Uint8Array> {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(bytes.length<8192||bytes.length>8*1024*1024||bytes[24]!==8||![2,6].includes(bytes[25]))return bytes;
  const w=view.getUint32(16),h=view.getUint32(20);
  if(w*h>16000000||bytes.length>w*h)return bytes;
  const {raw,changed,compressed,replace}=await pngRows(bytes);
  if(!changed)return bytes;
  const stream=new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'));
  const packed=new Uint8Array(await new Response(stream).arrayBuffer());
  return packed.length<compressed.length?replace(packed):bytes;
}

/** Текст и однотонные области с небольшим числом оттенков. Используем цветную
 * палитру даже для почти чёрно-белых условий с отдельными цветными пометками.
 * Фотографии и прозрачность оставляем обычному кодировщику. */
export function screenshotPng(pixels:Uint8ClampedArray,width:number,height:number,quality:number):Uint8Array|undefined {
  const levels=Math.round(255/(1+(100-quality)*.9));
  const table=Uint8Array.from({length:256},(_,i)=>Math.round(i*levels/255));
  const indices=new Map<number,number>(),sums=new Float64Array(256*4);
  const rows=new Uint8Array((width+1)*height);
  let same=0;
  for(let y=0,i=0;y<height;y++){
    let at=y*(width+1)+1; // фильтр 0
    for(let x=0;x<width;x++,i+=4){
      if(pixels[i+3]!==255)return;
      const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
      if(x&&r===pixels[i-4]&&g===pixels[i-3]&&b===pixels[i-2])same++;
      // У чистого фона и чёрного текста свои цвета, не смешиваем с полутоном края.
      const key=r+g+b===765?-1:r+g+b===0?-2:(table[r]<<16)|(table[g]<<8)|table[b];
      let index=indices.get(key);
      if(index===undefined){
        index=indices.size;if(index===256)return;
        indices.set(key,index);
      }
      rows[at++]=index;
      const j=4*index;
      sums[j]+=r;sums[j+1]+=g;sums[j+2]+=b;sums[j+3]++;
    }
  }
  // Низкое качество не должно превращать чёрно-белую фотографию в плакат.
  if(quality<100&&same<width*height*.4)return;
  const palette=new Uint8Array(indices.size*3);
  for(let i=0;i<indices.size;i++)for(let c=0;c<3;c++)palette[3*i+c]=Math.round(sums[4*i+c]/sums[4*i+3]);
  return encodeRows(rows,width,height,8,3,palette);
}

function encodeRows(rows:Uint8Array,width:number,height:number,depth:number,type:number,palette?:Uint8Array):Uint8Array {
  const header=new Uint8Array(13),view=new DataView(header.buffer);
  view.setUint32(0,width);view.setUint32(4,height);header[8]=depth;header[9]=type;
  const chunks=[pngChunk('IHDR',header)];
  if(palette)chunks.push(pngChunk('PLTE',palette));
  chunks.push(pngChunk('IDAT',imageZlib(rows)??zlibSync(rows,{level:9})),pngChunk('IEND',new Uint8Array()));
  const png=new Uint8Array(chunks.reduce((n,c)=>n+c.length,8));png.set(signature);
  let at=8;for(const c of chunks){png.set(c,at);at+=c.length;}
  return png;
}

/** Упаковываем индексы старшими битами вперёд. Каждая строка начинается
 * с отдельного байта фильтра 0 и не использует свободные биты предыдущей. */
export function adaptivePng(pixels:Uint8ClampedArray,width:number,height:number,quality:number):Uint8Array|undefined {
  const palette=screenshotPalette(pixels,quality);
  if(!palette)return;
  const {index,entries}=palette,n=entries.length/3,depth=n<=2?1:n<=4?2:n<=16?4:8;
  const stride=1+Math.ceil(width*depth/8),rows=new Uint8Array(stride*height);
  for(let y=0,i=0;y<height;y++){
    const start=y*stride+1;
    for(let bit=0;bit<width*depth;bit+=depth,i+=4){
      const color=(pixels[i]<<16)|(pixels[i+1]<<8)|pixels[i+2];
      rows[start+(bit>>>3)]|=index.get(color)!<<(8-depth-(bit&7));
    }
  }
  return encodeRows(rows,width,height,depth,3,entries);
}

function luminance(pixels:Uint8ClampedArray,i:number):number {
  return Math.floor((299*pixels[i]+587*pixels[i+1]+114*pixels[i+2])/1000);
}

const MIN_INK_CONTRAST=40;

// Сглаживание делит тонкий штрих между соседними пикселями. Оба могут
// оказаться светлее 128. Поперёк штриха ищем минимум яркости на светлом
// фоне. Для слегка размытого текста смотрим на фон до двух пикселей с каждой стороны.
function thinInk(pixels:Uint8ClampedArray,i:number,tone:number,step:number,moreLeft:boolean,moreRight:boolean,diagonal=false):boolean {
  if(pixels[i-step+3]!==255||pixels[i+step+3]!==255)return false;
  let left=luminance(pixels,i-step);
  let right=luminance(pixels,i+step);
  // При равном покрытии двух пикселей оставляем первый. Этот случай
  // проверяем только по осям, иначе другая диагональ добавит второй.
  if(left<=tone||right<tone||diagonal&&right===tone)return false;
  if(moreLeft&&left<255&&pixels[i-2*step+3]===255)left=Math.max(left,luminance(pixels,i-2*step));
  if(moreRight&&right<255&&pixels[i+2*step+3]===255)right=Math.max(right,luminance(pixels,i+2*step));
  return right>tone&&Math.max(left,right)>=224&&left+right>=2*(tone+MIN_INK_CONTRAST);
}

function inkRow(pixels:Uint8ClampedArray,width:number,height:number,y:number,row:Uint8Array):void {
  for(let x=0,i=4*y*width;x<width;x++,i+=4){
    const tone=luminance(pixels,i);
    let ink=tone<128;
    if(!ink&&tone<=255-MIN_INK_CONTRAST&&pixels[i+3]===255){
      const horizontal=x>0&&x+1<width,vertical=y>0&&y+1<height;
      const left=x>=2,right=x+2<width,above=y>=2,below=y+2<height;
      ink=horizontal&&thinInk(pixels,i,tone,4,left,right)
        ||vertical&&thinInk(pixels,i,tone,4*width,above,below)
        ||horizontal&&vertical&&(thinInk(pixels,i,tone,4*(width-1),above&&right,below&&left,true)
          ||thinInk(pixels,i,tone,4*(width+1),above&&left,below&&right,true));
    }
    row[x]=ink?1:0;
  }
}

// Диагональный минимум может дать выступ в один пиксель над краем засечки.
// Рассматриваем только одиночный выступ или выемку на одной стороне линии.
// У тонких перемычек и отдельных точек такого соседства нет.
function serifInk(pixels:Uint8ClampedArray,i:number,mask:Uint8Array,j:number,width:number):boolean {
  const ink=!!mask[j],left=mask[j-1],right=mask[j+1],up=mask[j-width],down=mask[j+width];
  // Поперёк края смотрим в сторону чернил, вдоль — на соседей по засечке.
  let across:number,along:number;
  if(up!==down&&left===right&&left!==mask[j]){
    across=up?-width:width;along=1;
  }else if(left!==right&&up===down&&up!==mask[j]){
    across=left?-1:1;along=width;
  }else return ink;
  if(mask[j-across-along]||mask[j-across+along])return ink;
  const tone=luminance(pixels,i);
  if(tone<128||tone>255-MIN_INK_CONTRAST)return ink;
  // Цвет под прозрачностью не должен служить опорой или фоном засечки.
  for(let dy=-1;dy<=1;dy++){
    const a=i+4*width*dy+3;
    if(pixels[a-4]!==255||pixels[a]!==255||pixels[a+4]!==255)return ink;
  }
  const base=i+4*across;
  if(luminance(pixels,base)>=tone)return ink;
  const before=mask[j+across-along],after=mask[j+across+along];
  const edge=Math.min(luminance(pixels,i-4*along),luminance(pixels,i+4*along));
  if(ink){
    // Настоящий конец тонкой засечки темнее фона поперёк неё.
    if(edge>tone)return true;
    return !(before&&luminance(pixels,base-4*along)<tone||after&&luminance(pixels,base+4*along)<tone);
  }
  // У стержня буквы локальный минимум иногда исчезает. Заполняем выемку
  // только на сплошной опоре, если она не светлее обеих соседних точек.
  return !!before&&!!after&&edge>=tone&&luminance(pixels,i-4*across)>=224;
}

/** Один бит на пиксель для непрозрачных скриншотов.
 * PNG с отдельной альфой требует не меньше 8 бит на канал. */
export function monochromePng(pixels:Uint8ClampedArray,width:number,height:number):Uint8Array {
  let alpha=false;
  for(let i=3;i<pixels.length;i+=4)if(pixels[i]!==255){alpha=true;break;}
  const stride=1+(alpha?2*width:Math.ceil(width/8)),rows=new Uint8Array(stride*height);
  // Не меняем маску при коррекции, иначе результат зависит от порядка обхода.
  const mask=new Uint8Array(3*width),row=mask.subarray(width,2*width),next=mask.subarray(2*width);
  inkRow(pixels,width,height,0,row);
  for(let y=0,i=0;y<height;y++){
    const start=y*stride+1,interior=y>0&&y+1<height;
    if(y+1<height)inkRow(pixels,width,height,y+1,next);
    for(let x=0;x<width;x++,i+=4){
      const ink=interior&&x>0&&x+1<width?serifInk(pixels,i,mask,width+x,width):!!row[x];
      if(alpha){
        rows[start+2*x]=ink?0:255;
        rows[start+2*x+1]=pixels[i+3];
      }else if(!ink)rows[start+(x>>>3)]|=0x80>>>(x&7);
    }
    mask.copyWithin(0,width);
  }
  return encodeRows(rows,width,height,alpha?8:1,alpha?4:0);
}
