// Сравнение на одной и той же рукописной траектории: крупно и при штатной толщине.
const { app, test } = window.__phaint;
const live = document.getElementById('live');
const rect = { x: 90, y: 120, width: 824, height: 236 };
app.view.reset();
app.selectTool('pen');
app.settings.grid.enabled = false;
app.settings.input.predict = false;
app.settings.sharedStyle.color = '#245298';
app.settings.pen.color = '#245298';
app.settingsChanged();

// Две идентичные записи касаний с заданными временами и лёгкой модуляцией нажима.
const word = [
  // п — входной штрих и две ножки
  'M0 58 C11 60 22 39 30 29 C36 21 37 22 33 32 L22 59 C32 39 45 21 53 24 C63 29 38 60 48 60',
  // е — петля
  'C54 61 67 45 76 41 C90 33 92 23 85 23 C73 22 60 46 64 55 C68 66 82 60 94 48',
  // р — выносной штрих и возврат к строке
  'C101 41 110 29 113 23 L87 94 C89 79 100 48 111 36 C126 17 141 24 134 40',
  'C128 55 118 63 111 59 C107 54 115 52 120 55 C132 59 142 44 149 34',
  // о — овал с выходным росчерком
  'C157 24 167 20 171 26 C175 35 165 51 155 57 C143 65 136 57 142 42',
  'C146 33 157 22 165 24 C171 26 162 33 169 35 C175 38 184 32 191 27',
].join(' ');
const loops = 'M0 49 C16 55 36 20 44 8 C49 0 46 -2 41 2 C28 13 14 48 23 50 C33 57 57 13 64 8 C72 1 77 3 72 12 C66 25 47 51 55 53 C63 56 77 39 91 37';

let clock = 2000;
function pointer(type, x, y, pressure) {
  const event = new PointerEvent(type, {
    pointerId: 5, pointerType: 'pen', isPrimary: true,
    clientX: x, clientY: y, pressure, bubbles: true, cancelable: true,
    button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1,
  });
  Object.defineProperty(event, 'timeStamp', { value: clock });
  clock += 5;
  live.dispatchEvent(event);
}
function write(path, x, y, scale, width) {
  app.widthSettings.width = width;
  const axis = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  axis.setAttribute('d', path);
  const length = axis.getTotalLength(), samples = Math.ceil(length * scale / 1.65);
  let px = x, py = y;
  for (let i = 0; i <= samples; i++) {
    const u = i / samples, p = axis.getPointAtLength(u * length);
    px = x + p.x * scale;
    py = y + p.y * scale;
    const contact = Math.min(1, (i + 1) / 8, (samples - i + 1) / 8);
    const pressure = .18 + contact * (.36 + .10 * Math.sin(u * 7 * Math.PI));
    pointer(i ? 'pointermove' : 'pointerdown', px, py, pressure);
  }
  pointer('pointerup', px, py, 0);
  clock += 600;
  return [...app.doc.values()].at(-1);
}
function label(text, left) {
  const caption = document.createElement('span');
  caption.textContent = text;
  Object.assign(caption.style, {
    position: 'fixed', pointerEvents: 'none', left: left + 'px', top: rect.y + 13 + 'px',
    color: '#334255', font: '500 16px -apple-system, sans-serif',
  });
  document.body.appendChild(caption);
}
const words = [];
if (app.tool.id !== 'pen') throw new Error('В новом профиле ожидалась обычная ручка');
const button = app.toolbar.el.querySelector('[data-action="tool.fountain"]');
if (!button?.querySelector('svg') || !button.title.includes('F')) throw new Error('На панели нужна кнопка пера с подсказкой F');
button.click();
test.key('KeyB');
const panel = app.panels.brush.el;
const controls = [...panel.querySelectorAll('fieldset:not([hidden]) > label.row')]
  .filter(row => !row.closest('details'));
if (controls.length !== 4 || !panel.querySelector('fieldset:not([hidden]) .pen-range') ||
    app.tool.id !== 'fountain' || !button.classList.contains('active')) {
  throw new Error('У пера должны быть диапазон, четыре ползунка и подсветка кнопки');
}
const details = panel.querySelector('details');
if (details.hidden || details.open) throw new Error('Настройки рисунка линии у пера должны быть свёрнуты');
details.querySelector('summary').click();
if (!details.open || !details.querySelector('[data-value="dash"]')) throw new Error('Панель должна давать доступ к рисунку линии');
details.querySelector('summary').click();
await test.idle();
const bounds = panel.getBoundingClientRect();
await test.shot('controls', {x: 0, y: 0, width: Math.ceil(bounds.right+15), height: Math.ceil(bounds.bottom+15)});
const normalWidth = app.settings.pen.width;
const nibWidth = app.settings.fountain.width;
test.key('F2');
if (!(app.settings.fountain.width > nibWidth) || app.settings.pen.width !== normalWidth) throw new Error('У пера должна быть своя толщина');
test.key('KeyF');
button.click();
if (app.tool.id !== 'fountain' || !button.classList.contains('active') || details.hidden) throw new Error('Повторный выбор пера сохраняет инструмент и панель');
test.key('KeyD');
test.key('KeyB');
for (const [column, fountain] of [false, true].entries()) {
  const x = rect.x + 26 + column * 400, y = rect.y;
  if (fountain) test.key('KeyF');
  if (app.tool.id !== (fountain ? 'fountain' : 'pen')) throw new Error('Выбран другой инструмент');
  label(fountain ? 'Перо' : 'Обычная ручка', x);
  words.push(write(word, x + 1, y + 9, 1.80, 7.3));
  write(word, x, y + 161, .72, 2.6);
  write(loops, x + 212, y + 178, .78, 3.2);
}
test.pointer('pointermove', rect.x + rect.width + 30, rect.y + rect.height + 30, 0, 'pen', { buttons: 0 });
await test.idle();
await test.shot('comparison', rect);
if (app.doc.size !== 6) throw new Error('В образце ожидалось шесть рукописных штрихов');
const svg = await app.files.worker.run('svg', app.files.snapshot());
const stored = await app.files.worker.run('native', svg);
for (const original of app.doc.values()) {
  const copy = stored.objects.find(o => o.id === original.id);
  if (!copy || copy.nibAngle !== original.nibAngle || copy.nibAspect !== original.nibAspect || !copy.pts.every((p,i) => p === original.pts[i]) || copy.pts.length !== original.pts.length) {
    throw new Error('Изменилась геометрия после открытия SVG');
  }
}
const paths = new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('path[fill]');
if (paths.length !== stored.objects.length) throw new Error('В SVG ожидался один путь на каждый штрих');
const ctx = document.createElement('canvas').getContext('2d');
const measure = object => {
  const index = stored.objects.findIndex(o => o.id === object.id);
  // Сечения задаются в системе оси. Применяем реальную матрицу SVG
  // (включая масштаб записи) и возвращаем начало в локальный ноль штриха.
  const element = paths[index], path = new Path2D();
  const local = new DOMMatrix().translate(-object.ox,-object.oy).multiply(element.transform.baseVal.consolidate().matrix);
  path.addPath(new Path2D(element.getAttribute('d')),local);
  const p = object.pts, sections = [], widths = [];
  // Снимаем сечения видимого SVG через каждые два пикселя оси. У наклонённого
  // эллипса ширина следа поперёк движения зависит ещё и от угла площадки.
  let next = 1;
  for (let i = 3; i < p.length; i += 3) {
    const dx = p[i] - p[i-3], dy = p[i+1] - p[i-2], length = Math.hypot(dx, dy);
    if (!length) continue;
    for (; next < length; next += 2) {
      const x = p[i-3] + dx * next/length, y = p[i-2] + dy * next/length;
      sections.push({x, y, nx: -dy/length, ny: dx/length});
    }
    next -= length;
  }
  for (const [i, s] of sections.entries()) {
    // У пересечений и параллельных ножек сечение может захватить соседнюю линию.
    if (sections.some((other, j) => Math.abs(i-j) > 16 && Math.hypot(s.x-other.x, s.y-other.y) < 14)) continue;
    if (!ctx.isPointInPath(path, s.x, s.y)) continue;
    let width = 0;
    for (const sign of [-1, 1]) {
      let d = .125;
      while (d < 14 && ctx.isPointInPath(path, s.x + sign*s.nx*d, s.y + sign*s.ny*d)) d += .25;
      width += d;
    }
    widths.push(width);
  }
  if (!widths.length) throw new Error('В рукописном штрихе не нашлось сечений чернил');
  widths.sort((a,b) => a-b);
  return { thin: widths[Math.floor(widths.length * .1)], thick: widths[Math.floor(widths.length * .9)] };
};
const [round, fountain] = words.map(measure);
if (words[0].nibAngle !== undefined || !Number.isFinite(words[1].nibAngle)) {
  throw new Error('Перьевая ручка должна сохранять направление своего отпечатка');
}
if (fountain.thin > .6 * round.thin || fountain.thick < 1.15 * round.thick) {
  throw new Error(`При одинаковом движении перьевая ручка потеряла контраст: ${JSON.stringify({round, fountain})}`);
}
app.selectTool('marker', false);
test.key('KeyF');
if (app.tool.id !== 'fountain') throw new Error('F должна выбирать перо из маркера');
test.key('KeyF');
if (app.tool.id !== 'fountain') throw new Error('После повторного F перо должно остаться активным');
test.key('KeyD');
if (app.tool.id !== 'pen' || app.settings.writingTool !== 'pen') throw new Error('D выбирает обычную ручку');
return { ok: true, objects: app.doc.size, round, fountain };
