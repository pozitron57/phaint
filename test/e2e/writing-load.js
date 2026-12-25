// Один раз: node test/e2e/writing-load.js > /tmp/phaint-writing.js
// Для каждой сборки: electron . --visible --run=/tmp/phaint-writing.js
// С ключом --pdf-first при подготовке сценария первый экспорт будет в PDF.
// Обе получают одинаковый .phaint и одни и те же движения без доступа из окна к репозиторию.
import { readFileSync } from 'node:fs';
import { defaultSettings } from '../../src/core/settings.ts';
import { makeImage, makeStroke } from '../../src/core/types.ts';
import { inkSample, inkSampleFrame } from '../../src/files/ink-sample.ts';
import { encodePhaint } from '../../src/files/phaint.ts';

const png = name => 'data:image/png;base64,' + readFileSync(new URL('../../assets/' + name, import.meta.url), 'base64');
const objects = [
  makeImage(1, 0, 90, 90, 398, 103, png('export-circuit.png')),
  makeImage(2, 1, 540, 90, 176, 101, png('concepts/comparison.png')),
];
const {x, y, width, height} = inkSampleFrame;
// Чуть разный размер записей, чтобы сжатие не превращало страницу в одну повторённую строку.
for (let i = 0; i < 28 * 8; i++) {
  const scale = .87 + .12 * Math.sin(i * 7.3);
  for (const stroke of inkSample) {
    const ox = 30 + i % 8 * width + scale * (stroke.ox - x);
    const oy = 340 + Math.floor(i / 8) * height + scale * (stroke.oy - y);
    const pts = stroke.pts.map(v => v * scale);
    objects.push({...makeStroke(objects.length + 1, objects.length, ox, oy, pts, stroke.color), brush: 'round'});
  }
}
const packed = await encodePhaint({objects, grid:defaultSettings().grid, view:{x:620, y:380, scale:1, rotSteps:0}});
// У образца есть ширина, но нет исходного нажатия. Восстанавливаем переменное нажатие по ширине.
const formula = inkSample.map(({ox, oy, pts}) => Array.from({length:pts.length / 3}, (_, i) =>
  [ox - x + pts[3*i], oy - y + pts[3*i+1], Math.min(.9, pts[3*i+2] / 6)]));
console.log(`return (${writingLoad})(${JSON.stringify(Buffer.from(packed).toString('base64'))}, ${JSON.stringify(formula)}, ${process.argv.includes('--pdf-first')});`);

async function writingLoad(source, formula, pdfFirst) {
  const {app, test} = window.__phaint, native = window.phaintNative;
  const {doc, files, view} = app;
  const assert = (ok, msg) => { if (!ok) throw Error(msg); };
  const choose = choices => native.testFiles('choices', {choices});
  const open = async name => {
    await choose({opens:[name]});
    assert(await files.open(), 'Не открылся ' + name);
    await test.idle();
  };
  const digest = async data => {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    return Array.from(hash, v => v.toString(16).padStart(2, '0')).join('');
  };
  const input = Uint8Array.fromBase64(source);
  const path = await native.testFiles('prepareBytes', {name:'lesson.phaint', bytes:input});
  await open('lesson.phaint');
  const result = {path, inputBytes:input.length, strokes:doc.size - 2, dpr:view.dpr};
  assert(input.length > 450000 && input.length < 550000 && [...doc.values()].filter(o => o.kind === 'image').length === 2,
    'Ожидался урок около 0,5 МБ с двумя картинками');

  // Временные метки пера одинаковы, реальное время обработки и интервалы кадров не подменяем.
  let stamp = 2000;
  const clock = new AbortController();
  for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
    window.addEventListener(type, event => {
      if (event.pointerId === 5) Object.defineProperty(event, 'timeStamp', {value:stamp += 7});
    }, {capture:true, signal:clock.signal});
  }
  for (const [tool, left] of [['pen', 170], ['fountain', 370]]) {
    app.selectTool(tool, false);
    await test.idle();
    const before = doc.size, intervals = [];
    let last, frame;
    const tick = t => {
      if (last !== undefined) intervals.push(t - last);
      last = t;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    await test.frames();
    const start = performance.now();
    for (const stroke of formula) await test.pen(stroke.map(([x,y,p]) => [left+x, 220+y, p]), 7);
    const ms = Math.round(performance.now() - start);
    cancelAnimationFrame(frame);
    intervals.sort((a,b) => a-b);
    const added = [...doc.values()].slice(before);
    assert(intervals.length && added.length === formula.length && added.every(o =>
      tool === 'pen' ? o.brush === 'round' : o.nibAngle !== undefined), 'Ввод ' + tool);
    result[tool] = {ms, frames:intervals.length, p95Ms:+intervals[Math.ceil(.95 * intervals.length) - 1].toFixed(2),
      maxMs:+intervals.at(-1).toFixed(2), over25ms:intervals.filter(t => t > 25).length};
  }
  clock.abort();
  await test.idle();
  const scene = document.querySelector('#scene').getContext('2d');
  result.canvas = await digest(scene.getImageData(0, 0, view.width, view.height).data);
  const original = [...doc.values()];
  const vectors = ['export.svg', 'export.pdf'];
  if (pdfFirst) vectors.reverse();
  for (const name of ['work.phaint', 'work.svg', ...vectors, 'export.png']) {
    await choose({saves:[name]});
    const start = performance.now();
    let pending;
    if (name.startsWith('work')) {
      pending = files.save(true);
    } else {
      pending = files.export();
      const dialog = document.querySelector('.export-dialog');
      dialog.querySelector('[data-format="' + name.split('.')[1] + '"]').click();
      dialog.querySelector('button.btn:last-child').click();
    }
    assert(await pending, 'Не записан ' + name);
    const ms = Math.round(performance.now() - start);
    const bytes = await native.testFiles('readBytes', {name});
    assert(bytes.length > 0 && bytes.length === files.lastWrite.bytes, 'Размер ' + name);
    // В PDF есть дата создания. Для него сравниваем страницы отдельно.
    result[name] = {ms, bytes:bytes.length, hash:name.endsWith('.pdf') ? undefined : await digest(bytes)};
  }
  for (const name of ['work.phaint', 'work.svg']) {
    await open(name);
    assert(doc.size === original.length && [...doc.values()].every((o,i) => {
      const old = original[i];
      if (o.kind !== old.kind || o.ox !== old.ox || o.oy !== old.oy) return false;
      if (o.kind === 'image') return o.width === old.width && o.height === old.height;
      return o.nibAngle === old.nibAngle && o.pts.length === old.pts.length && o.pts.every((v,j) => v === old.pts[j]);
    }), 'Изменились штрихи или картинки в ' + name);
  }
  return result;
}
