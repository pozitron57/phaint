// Skia разворачивает палитру PNG в RGB. Возвращаем исходные цвета, включая
// однобитные скриншоты. Для многоцветных снимков пробуем предсказание строк.
import { PDFArray, PDFHexString, PDFName, PDFNumber, PDFRawStream, type PDFDict } from 'pdf-lib';
import { deflateSync, inflateSync } from 'node:zlib';
import { imageZlib } from '../src/files/image-zlib.ts';

const name=PDFName.of;
function number(dict:PDFDict,key:string):number {
  const value=dict.lookup(name(key));return value instanceof PDFNumber?value.asNumber():NaN;
}

function indexed(pixels:Buffer,dict:PDFDict):{indices:Buffer;bits:1|2|4|8}|undefined {
  const colors=new Map<number,number>(),palette=Buffer.alloc(256*3);
  const indices=Buffer.allocUnsafe(pixels.length/3);
  for(let i=0,j=0;i<pixels.length;i+=3,j++){
    const rgb=pixels.readUIntBE(i,3);
    let index=colors.get(rgb);
    if(index===undefined){
      index=colors.size;if(index===256)return;
      colors.set(rgb,index);palette.writeUIntBE(rgb,index*3,3);
    }
    indices[j]=index;
  }
  const lookup=PDFHexString.of(palette.toString('hex',0,colors.size*3));
  dict.set(name('ColorSpace'),dict.context.obj(['Indexed',dict.get(name('ColorSpace')),colors.size-1,lookup]));
  return {indices,bits:colors.size<=2?1:colors.size<=4?2:colors.size<=16?4:8};
}

/** В PDF первый пиксель занимает старшие биты. Каждая строка начинается
 * с нового байта, даже когда последний байт предыдущей заполнен не целиком. */
function packIndices(indices:Buffer,width:number,height:number,bits:1|2|4):Buffer {
  const stride=Math.ceil(width*bits/8),out=Buffer.alloc(stride*height);
  for(let y=0,i=0;y<height;y++){
    const row=y*stride;
    for(let x=0;x<width;x++,i++){
      const offset=x*bits;
      out[row+(offset>>3)]|=indices[i]<<(8-bits-(offset&7));
    }
  }
  return out;
}

/** У скриншотов большие однотонные области. Разности по вертикали помогают на
 * сканах, но портят сжатие текста. Оцениваем выигрыш по модулям знаковых байтов
 * и не запускаем второй Deflate на полных 16 Мп. */
function predictRows(pixels:Buffer,width:number,height:number,dict:PDFDict):Buffer {
  const stride=width*3,rows=new Uint8Array(height);
  let total=0,saved=0;
  for(let y=1;y<height;y++){
    let raw=0,up=0;
    for(let i=y*stride;i<(y+1)*stride;i++){
      raw+=Math.abs(pixels.readInt8(i));
      up+=Math.abs((pixels[i]-pixels[i-stride])<<24>>24);
    }
    total+=raw;
    if(3*up<raw){rows[y]=2;saved+=raw-up;}
  }
  if(2*saved<=total)return pixels;
  const out=Buffer.allocUnsafe(pixels.length+height);
  for(let y=0;y<height;y++){
    const from=y*stride,to=from+y;
    out[to]=rows[y];
    if(!rows[y])pixels.copy(out,to+1,from,from+stride);
    else for(let i=0;i<stride;i++)out[to+1+i]=pixels[from+i]-pixels[from+i-stride];
  }
  dict.set(name('DecodeParms'),dict.context.obj({Predictor:15,Colors:3,Columns:width,BitsPerComponent:8}));
  return out;
}

export function compactPdfImage(image:PDFRawStream):PDFRawStream|undefined {
  const d=image.dict;
  if(d.get(name('Filter'))!==name('FlateDecode')||number(d,'BitsPerComponent')!==8||
    ['Decode','DecodeParms','ImageMask','Mask','Interpolate'].some(key=>d.has(name(key))))return;
  const space=d.lookup(name('ColorSpace'));
  if(space!==name('DeviceRGB')){
    if(!(space instanceof PDFArray)||space.get(0)!==name('ICCBased'))return;
    const profile=space.lookup(1);
    if(!(profile instanceof PDFRawStream)||number(profile.dict,'N')!==3)return;
  }
  const width=number(d,'Width'),height=number(d,'Height'),size=width*height*3;
  if(![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=12000)||size>48000000)return;
  let pixels:Buffer;
  try{pixels=inflateSync(image.contents,{maxOutputLength:size});}catch{return;}
  if(pixels.length!==size)return;
  const dict=d.clone(),palette=indexed(pixels,dict);
  const compress=(samples:Buffer)=>imageZlib(samples)??deflateSync(samples,{level:9});
  let bytes:Uint8Array;
  if(palette&&palette.bits!==8){
    const {indices,bits}=palette;
    bytes=compress(packIndices(indices,width,height,bits));
    // У букв, сдвинутых на один пиксель, при упаковке меняются границы байтов.
    // Для 2 и 4 бит сравниваем и побайтную запись тех же индексов.
    const wide=bits===1?undefined:compress(indices);
    if(wide&&wide.length<bytes.length)bytes=wide;
    else dict.set(name('BitsPerComponent'),PDFNumber.of(bits));
  }else{
    bytes=palette?compress(palette.indices):deflateSync(predictRows(pixels,width,height,dict),{level:9});
  }
  if(bytes.length+dict.sizeInBytes()>=image.contents.length+d.sizeInBytes())return;
  return PDFRawStream.of(dict,bytes);
}
