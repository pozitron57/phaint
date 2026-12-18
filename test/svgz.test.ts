import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync,gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { gzip } from 'libdeflate-wasm';
import { setImageCodec } from '../src/files/image-zlib.ts';
import { encodeSvgz,decodeSvgz } from '../src/files/svgz.ts';
import { exportFormat,exportName,workingName,workingFormat,repeatExportName } from '../src/files/names.ts';

test('SVGZ: совместимость gzip в обе стороны, UTF-8 и контрольная сумма',async()=>{
  const svg='<svg xmlns="http://www.w3.org/2000/svg"><text>'+'Закон Ома 🖋'.repeat(31000)+'</text></svg>';
  const bytes=await encodeSvgz(svg);
  assert.equal(gunzipSync(bytes).toString('utf8'),svg);
  const fromOther=gzipSync(svg,{level:9});
  assert.equal(await decodeSvgz(fromOther),svg);
  assert.equal(await decodeSvgz(bytes),svg);
  await assert.rejects(decodeSvgz(bytes,1000),/256/);
  await assert.rejects(decodeSvgz(bytes.subarray(0,-3)),/SVGZ/);
  bytes[bytes.length-8]^=1;
  await assert.rejects(decodeSvgz(bytes),/SVGZ/);
  await assert.rejects(decodeSvgz(gzipSync(Uint8Array.of(0xff))),/SVGZ/);
});

test('SVGZ: встроенный gzip и запасной кодек сохраняют тот же UTF-8',async()=>{
  const svg='<svg><text>'+'Задача № 5 🖋'.repeat(1000)+'</text></svg>';
  setImageCodec(Uint8Array.of(42));
  assert.equal(gunzipSync(await encodeSvgz(svg)).toString(),svg);
  setImageCodec(new Uint8Array(readFileSync(new URL(import.meta.resolve('libdeflate-wasm/libdeflate.wasm')))));
  const bytes=await encodeSvgz(svg);
  assert.deepEqual(bytes,gzip(new TextEncoder().encode(svg),9));
  assert.equal(gunzipSync(bytes).toString(),svg);
  assert.equal(await decodeSvgz(bytes),svg);
});

test('рабочее расширение, история SVGZ и имена выделений',()=>{
  for(const name of ['урок.PHAINT','пример.svg','тест.SvGZ'])assert.equal(workingName(name),name);
  assert.equal(workingFormat('lesson.SVGZ'),'svgz');
  assert.equal(workingFormat('lesson.phaint'),'phaint');
  assert.equal(exportFormat('Урок.SVGZ'),'svgz');
  assert.equal(exportFormat('Урок.phaint'),undefined);
  assert.equal(exportName('урок.phaint','svgz'),'урок.svgz');
  assert.equal(exportName('1889p.svgz','svg',true),'1889-part.svg');
  assert.equal(exportName('урок.SVGZ','svgz'),'урок — копия.svgz');
  assert.equal(repeatExportName('урок.svgz','pdf'),'урок.pdf');
});
