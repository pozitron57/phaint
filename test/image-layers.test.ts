// Проверка экспорта слоёв без DOM. Сборку настоящего PNG выполняет сценарий Electron.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { imageMarkup,parseLayers,type ImageLayers } from '../src/files/image-layers.ts';
import { imageZlib,setImageCodec } from '../src/files/image-zlib.ts';
import { mergeSettings } from '../src/core/settings.ts';
import { imageMode } from '../src/files/export-options.ts';

const sample:ImageLayers={width:400,height:300,background:'data:image/png;base64,QQ==',
  photos:[{x:10,y:15,width:175,height:108,source:'data:image/jpeg;base64,Qg=='},
    {x:196,y:16,width:180,height:114,source:'data:image/jpeg;base64,Qw=='}]};

test('слои картинок: одинаковое чтение SVG 1.1 и 2.0, в том числе из symbol',()=>{
  for(const href of ['xlink:href','href']){
    const source=imageMarkup(200,150,href,'',sample);
    assert.deepEqual(parseLayers(source),sample);
    const shared=imageMarkup('100%','100%',href,'',sample);
    assert.deepEqual(parseLayers('<symbol id="im">'+shared+'</symbol>'),sample);
    assert.equal(imageMarkup(200,150,href,'url'),'<image width="200" height="150" '+href+'="url"/>');
  }
});
test('слои картинок: отклоняем чужие URL, превышение размеров и выход за край',()=>{
  const svg=imageMarkup(200,150,'href','',sample);
  for(const bad of [
    svg.replace('400 300','40000 30000'),svg.replace('x="10"','x="380"'),
    svg.replace('data:image/jpeg;base64,','https://'),svg.replace('image/jpeg','image/svg+xml'),
    svg.replace('width="175"','width="0"'),svg.replace('</svg>',''),svg.replace('x="10"','x="-10"'),
  ])assert.throws(()=>parseLayers(bad));
});
test('экспорт: обработка скриншотов независима у SVG и PDF, неизвестный режим безопасен',()=>{
  const saved=mergeSettings({export:{svg:{imageMode:'mono',imageQuality:80},pdf:{imageMode:'palette',imageMaxSide:0}}});
  const restored=mergeSettings(saved);
  assert.equal(restored.export.svg.imageMode,'mono');
  assert.equal(restored.export.svg.imageQuality,80);
  assert.equal(restored.export.pdf.imageMode,'palette');
  assert.equal(restored.export.pdf.imageMaxSide,0);
  for(const value of [undefined,null,'__proto__',25,{}])assert.equal(imageMode(value),'hybrid');
  assert.equal(mergeSettings({export:{svg:{imageMode:'standard'}}}).export.svg.imageMode,'standard');
});
test('встроенный Deflate для PNG и PDF сохраняет все индексы',()=>{
  const input=Uint8Array.from({length:200000},(_,i)=>i%1000<940?0:i%256);
  assert.equal(imageZlib(input),undefined);
  setImageCodec(new Uint8Array(readFileSync(new URL(import.meta.resolve('libdeflate-wasm/libdeflate.wasm')))));
  const result=imageZlib(input);
  assert.ok(result&&result.length<input.length);
  assert.deepEqual(inflateSync(result),Buffer.from(input));
});
