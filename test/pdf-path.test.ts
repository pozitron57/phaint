import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { optimizePdf } from '../electron/pdf-optimize.ts';
import { pdfPathZlib, setImageCodec } from '../src/files/image-zlib.ts';

test('PDF сохраняет точную запись всех путей с libdeflate и при отказе WebAssembly',async()=>{
  const raw=(`100.099998 20.2000008 m
10.333333 20.6666667 40.1199989 50 60.2999992 70 c
-0 1.0 l
0.0000099999998 12.345679 l
10000.0000001 -.120000001 m
+10.0000001 -20.3000001 443.702393 3312.34567 re
987654.313 0.100000001 l
S
`).repeat(64);
  const expected=Buffer.from((`100.1 20.2 m
10.333333 20.6666667 40.12 50 60.3 70 c
0 1 l
.00001 12.345679 l
10000 -.12 m
10 -20.3 443.7024 3312.3457 re
987654.3 .1 l
S
`).repeat(64));
  const source=await PDFDocument.create();
  const ref=source.context.register(source.context.stream(raw));
  source.addPage().node.set(PDFName.of('Contents'),ref);
  const pdf=await source.save();
  const packed=async()=>{
    const result=await PDFDocument.load(await optimizePdf(pdf));
    const stream=result.context.lookup(ref);
    assert.ok(stream instanceof PDFRawStream);
    assert.deepEqual(inflateSync(stream.contents),expected);
    return stream.contents;
  };
  setImageCodec(Uint8Array.of(42));
  await packed();
  setImageCodec(new Uint8Array(readFileSync(new URL(import.meta.resolve('libdeflate-wasm/libdeflate.wasm')))));
  assert.deepEqual(await packed(),pdfPathZlib(expected));
});
