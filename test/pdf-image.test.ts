// Независимо читаем индексы палитры и предсказанные строки как RGB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { PDFArray, PDFContext, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';
import { compactPdfImage } from '../electron/pdf-image.ts';
import { optimizePdf } from '../electron/pdf-optimize.ts';

const name=PDFName.of;
const attributes={Type:'XObject',Subtype:'Image',Width:257,Height:73,BitsPerComponent:8,ColorSpace:'DeviceRGB'};
const {Width:w,Height:h}=attributes;

test('PDF: палитра восстанавливает все три канала, сохраняет профиль ICC и маску прозрачности',async()=>{
  const pdf=await PDFDocument.create(),page=pdf.addPage(),ctx=pdf.context;
  const profile=ctx.register(ctx.stream('ICC',{N:3}));
  const alpha=Buffer.alloc(w*h);for(let i=0;i<alpha.length;i++)alpha[i]=i%255;
  const mask=ctx.register(ctx.flateStream(alpha,{...attributes,ColorSpace:'DeviceGray'}));
  const rgb=Buffer.alloc(w*h*3);
  for(let i=0;i<rgb.length;i+=3)rgb.writeUIntBE(((i*i>>>10)%256)*0x10100+17,i,3);
  const image=ctx.flateStream(rgb,{...attributes,ColorSpace:['ICCBased',profile],SMask:mask});
  const ref=ctx.register(image);page.node.setXObject(name('Img'),ref);
  const bytes=await pdf.save(),optimized=await optimizePdf(bytes);
  assert.ok(optimized.length<bytes.length);
  const doc=await PDFDocument.load(optimized),saved=doc.context.lookup(ref);
  assert.ok(saved instanceof PDFRawStream);
  const space=saved.dict.lookup(name('ColorSpace'),PDFArray);
  assert.equal(space.get(0),name('Indexed'));assert.equal(space.lookup(1,PDFArray).get(1),profile);
  const lookup=Buffer.from(space.lookup(3,PDFHexString).asBytes()),indices=inflateSync(saved.contents);
  const restored=Buffer.alloc(indices.length*3);
  for(let i=0;i<indices.length;i++)restored.writeUIntBE(lookup.readUIntBE(indices[i]*3,3),i*3,3);
  assert.deepEqual(restored,rgb);
  assert.equal(saved.dict.get(name('SMask')),mask);
  const smask=doc.context.lookup(mask);assert.ok(smask instanceof PDFRawStream);
  assert.deepEqual(inflateSync(smask.contents),alpha);
});

test('PDF: в многоцветном RGB предсказание строк сохраняет исходные байты',()=>{
  const ctx=PDFContext.create(),rgb=Buffer.alloc(w*h*3);
  for(let i=0;i<rgb.length;i++)rgb[i]=i%(3*w)*113+(1+i%3)*Math.floor(i/(3*w));
  const source=ctx.flateStream(rgb,attributes),saved=compactPdfImage(source);
  assert.ok(saved&&saved.contents.length<source.contents.length);
  assert.equal(saved.dict.get(name('ColorSpace')),name('DeviceRGB'));
  const params=saved.dict.lookup(name('DecodeParms'),PDFDict);
  for(const [key,value] of Object.entries({Predictor:15,Colors:3,Columns:w,BitsPerComponent:8})){
    assert.equal(params.lookup(name(key),PDFNumber).asNumber(),value);
  }
  const data=inflateSync(saved.contents),restored=Buffer.alloc(rgb.length);
  for(let y=0;y<h;y++){
    const start=(w*3+1)*y,filter=data[start];
    assert.ok(filter===0||filter===2);
    for(let i=0;i<w*3;i++)restored[w*3*y+i]=data[start+i+1]+(filter===2?restored[w*3*(y-1)+i]:0);
  }
  assert.deepEqual(restored,rgb);
});

test('PDF: JPEG, маски, нестандартные параметры и неверный размер потока остаются нетронутыми',()=>{
  const ctx=PDFContext.create(),plain=ctx.flateStream(Buffer.alloc(w*h*3),attributes);
  assert.ok(compactPdfImage(plain));
  for(const change of [{Filter:'DCTDecode'},{Mask:[0,1,0,1,0,1]},{ImageMask:true},{Interpolate:true},
    {ColorSpace:'DeviceCMYK'},{Decode:[0,1]},{DecodeParms:{Predictor:15}},{Width:w-1},{Height:h+1},{Width:15000}]){
    const other=ctx.stream(plain.contents,{...attributes,Filter:'FlateDecode',...change});
    assert.equal(compactPdfImage(other),undefined);
  }
  assert.equal(compactPdfImage(ctx.flateStream(Buffer.alloc(3),{...attributes,Width:1,Height:1})),undefined);
});
