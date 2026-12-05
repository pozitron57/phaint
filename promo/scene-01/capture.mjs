// Запись и проверка в изолированном окне Electron, с отдельным профилем и файловыми диалогами.
import { spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import electron from 'electron';

export function inPhaint(temp, name, fn, args) {
  const script = join(temp, name + '.js');
  writeFileSync(script, 'return await (' + fn.toString() + ')(' + JSON.stringify(args) + ');');
  // Electron завершает тест сразу после console.log. Обычный файл принимает и большой атлас синхронно.
  const output = join(temp, name + '.log'), fd = openSync(output, 'w');
  let run;
  try {
    run = spawnSync(electron, ['.', '--run=' + script, '--size=1920x1080',
      '--shot=' + join(temp, name + '.png'), '--test-data=' + mkdtempSync(join(temp, name + '-profile-'))],
    { encoding: 'utf8', stdio: ['ignore', fd, 'pipe'], timeout: 90000 });
  } finally { closeSync(fd); }
  const line = readFileSync(output, 'utf8').split('\n').find(s => s.startsWith('RESULT '));
  const report = line && JSON.parse(line.slice(7));
  if (run.status !== 0 || !report?.ok) throw Error(report?.error || run.error?.message || run.stderr || 'Ошибка запуска Phaint');
  return report.result;
}

// Эту функцию Electron исполняет целиком в рендерере приложения.
export async function capture({ sheet, icon, strokes, hand, brush, ink, fps }) {
  const { app, test } = window.__phaint;
  const native = window.phaintNative;
  await native.testFiles('prepare', { name: 'keyboard.ru.svg', text: sheet });
  await native.testFiles('choices', { choices: { opens: ['keyboard.ru.svg'] } });
  if (!await app.files.open()) throw Error('Не удалось открыть русскую шпаргалку');
  app.view.restore({ scale: 1, rotSteps: 0, x: app.view.width / (2 * app.view.dpr), y: app.view.height / (2 * app.view.dpr) });
  app.settings.grid.enabled = false;
  Object.assign(app.settings.fountain, brush);
  app.settings.sharedStyle.color = ink;
  app.selectTool('pen', false);
  test.key('KeyF');
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyF', bubbles: true }));
  if (app.tool.id !== 'fountain') throw Error('F должна выбрать перо');

  const ns = 'http://www.w3.org/2000/svg';
  const live = document.getElementById('live');
  const bounds = live.getBoundingClientRect();
  function pointer(type, t, x, y, pressure) {
    const event = new PointerEvent(type, {
      pointerId: 5, pointerType: 'pen', isPrimary: true, clientX: x + bounds.left, clientY: y + bounds.top,
      pressure, bubbles: true, cancelable: true, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1,
    });
    Object.defineProperty(event, 'timeStamp', { value: t });
    live.dispatchEvent(event);
    return [t, event.clientX - bounds.left, event.clientY - bounds.top, event.pressure];
  }
  const recorded = [];
  for (const stroke of strokes) {
    const axis = document.createElementNS(ns, 'path');
    axis.setAttribute('d', stroke.d);
    const total = axis.getTotalLength(), steps = Math.ceil(total * hand.scale / 1.55);
    const samples = [];
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const distance = total * (u - .61 * Math.sin(2 * Math.PI * u) / (2 * Math.PI));
      const p = axis.getPointAtLength(distance);
      const a = axis.getPointAtLength(Math.max(0, distance - 1));
      const b = axis.getPointAtLength(Math.min(total, distance + 1));
      const down = (b.y - a.y) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
      const edge = Math.min(1, distance / 9, (total - distance) / 15);
      const lift = stroke.letter === 't' && !stroke.accent ? Math.min(1, (1 - u) * 2.4) : 1;
      const pressure = stroke.dot ? .77 :
        .13 + edge * lift * (stroke.accent ?? 1) * (.44 + .24 * down + .045 * Math.sin(u * 10));
      const t = (stroke.start + (stroke.end - stroke.start) * u) * 1000 / fps;
      samples.push(pointer(i ? 'pointermove' : 'pointerdown', t, hand.x + hand.scale * p.x, hand.y + hand.scale * p.y, pressure));
    }
    const [t, x, y] = samples.at(-1);
    pointer('pointerup', t, x, y, 0);
    const object = [...app.doc.values()].at(-1);
    if (object?.nibAngle === undefined || object.color !== ink) throw Error('Ожидался штрих пера');
    const data = new Uint8Array(object.pts.buffer, object.pts.byteOffset, object.pts.byteLength);
    recorded.push({ samples, points: btoa(String.fromCharCode(...data)), ox: object.ox, oy: object.oy });
  }

  const xml = new DOMParser();
  const root = xml.parseFromString(sheet, 'image/svg+xml').documentElement;
  const group = root.querySelector('g');
  group.querySelector(':scope > rect').remove(); // Бумага уходит независимо от клавиш.
  const rectangles = [...group.children].filter(e => e.localName === 'rect' && +e.getAttribute('height') > 1);
  const keys = rectangles.map(e => ({
    label: e.nextElementSibling.textContent,
    x: +e.getAttribute('x'), y: +e.getAttribute('y'), w: +e.getAttribute('width'), h: +e.getAttribute('height'),
  }));
  async function raster(svg, width, height) {
    svg.setAttribute('width', width);
    svg.setAttribute('height', height);
    const image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(image, 0, 0);
    return canvas.toDataURL('image/png').split(',')[1];
  }
  const atlas = await raster(root, 2604, 1444);
  const index = keys.findIndex(k => k.label === 'F');
  if (index < 0) throw Error('В шпаргалке отсутствует F');
  const face = rectangles[index], key = keys[index];
  const active = root.cloneNode(false), activeGroup = group.cloneNode(false);
  active.append(activeGroup);
  for (let e = face; e && e !== rectangles[index + 1]; e = e.nextElementSibling) {
    const part = e.cloneNode(true);
    if (e === face) { part.setAttribute('fill', ink); part.setAttribute('stroke', '#192e68'); }
    if (e.localName === 'text') part.setAttribute('fill', 'white');
    if (e.localName === 'g') part.setAttribute('color', 'white');
    activeGroup.append(part);
  }
  active.setAttribute('viewBox', [key.x - 2, key.y - 2, key.w + 4, key.h + 4].join(' '));
  const activeF = await raster(active, (key.w + 4) * 2, (key.h + 4) * 2);

  const source = xml.parseFromString(icon, 'image/svg+xml');
  const nib = root.cloneNode(false), metal = source.getElementById('metal').cloneNode(true);
  nib.setAttribute('viewBox', '-27 19 54 104');
  const tip = source.getElementById('nib').cloneNode(true);
  tip.removeAttribute('transform');
  const holder = document.createElementNS(ns, 'path');
  holder.setAttribute('d', 'M-6 55L-5 25Q-5 21 0 21Q5 21 5 25L6 55Z');
  holder.setAttribute('fill', ink);
  const edge = tip.querySelector('path[fill="url(#metal)"]');
  edge.setAttribute('stroke', '#77869d');
  edge.setAttribute('stroke-width', '1.1');
  nib.append(metal, holder, tip);
  return { recorded, keys, atlas, activeF, nib: await raster(nib, 162, 312) };
}

// Проверка конечного SVG обычным открытием и касаниями в X, включая точку i и перекладину t.
export async function verifyLetters({ svg, probes }) {
  const { app, test } = window.__phaint, native = window.phaintNative;
  await native.testFiles('prepare', { name: 'Phaint.svg', text: svg });
  await native.testFiles('choices', { choices: { opens: ['Phaint.svg'] } });
  if (!await app.files.open()) throw Error('Не удалось открыть Phaint.svg');
  const objects = [...app.doc.values()].sort((a, b) => a.z - b.z);
  if (objects.length !== 6 || objects.some(o => o.kind !== 'vector')) throw Error('Ожидалось шесть векторных букв');
  app.selectTool('select', false);
  const ctx = document.createElement('canvas').getContext('2d');
  const paths = objects.map(o => new Path2D(o.d));
  for (const { letter, points } of probes) {
    const index = 'Phaint'.indexOf(letter), target = objects[index];
    const p = points.find(([x, y]) => paths.every((path, i) => ctx.isPointInPath(path, x, y) === (index === i)));
    if (!p) throw Error('Нет внутренней точки штриха ' + letter);
    const [x, y] = p, m = target.matrix;
    const screen = app.view.toScreen(target.ox + m.e + m.a*x + m.c*y, target.oy + m.f + m.b*x + m.d*y);
    app.selection.show(null);
    test.pointer('pointerdown', screen.x, screen.y, .6);
    test.pointer('pointerup', screen.x, screen.y, 0);
    if (app.selection.objects.length !== 1 || app.selection.selected.id !== target.id) throw Error('Выбор буквы ' + letter);
  }
  app.selection.show(null);
  await test.idle();
  return objects.length;
}
