// Проверяем все объекты, включая изображения внутри Pattern: один get_images их пропускает.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PDFDocument,PDFName,PDFRawStream,decodePDFRawStream} from 'pdf-lib';
export async function verifyScreenshotPdf({hybrid,mono}){
 const images=async path=>{
   const doc=await PDFDocument.load(await readFile(path));
   return doc.context.enumerateIndirectObjects().flatMap(([,obj])=>obj instanceof PDFRawStream&&
     obj.dict.get(PDFName.of('Subtype'))===PDFName.of('Image')?[obj.dict]:[]);
 };
 const layers=await images(hybrid),bw=await images(mono);
 assert.equal(layers.length,2,'слои текста и фотографии');
 assert.equal(layers.filter(d=>d.get(PDFName.of('Filter'))===PDFName.of('DCTDecode')).length,1,'один JPEG');
 assert.equal(bw.length,1);
 assert.equal(bw[0].get(PDFName.of('BitsPerComponent')).asNumber(),1,'сохранён однобитный растр');
}
export async function verifyVectorPdf(path,minPaths=21){
 const doc=await PDFDocument.load(await readFile(path));assert.equal(doc.getPageCount(),1);
 let paths=0;
 for(const [,object] of doc.context.enumerateIndirectObjects()){
  if(!(object instanceof PDFRawStream))continue;
  assert.notEqual(object.dict.get(PDFName.of('Subtype')),PDFName.of('Image'),'сетка и линии не должны превращаться в картинки');
  assert.notEqual(object.dict.get(PDFName.of('Type')),PDFName.of('Pattern'),'сетка PDF записана явными линиями');
  const text=Buffer.from(decodePDFRawStream(object).decode()).toString('latin1');paths+=(text.match(/\bm\b/g)||[]).length;
 }
 assert.ok(paths>=minPaths,'есть ожидаемые векторные пути');
}
