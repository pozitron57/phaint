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
  app.settings.pen.width = width;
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
if (app.settings.pen.fountain !== false) throw new Error('В новом профиле ожидалась обычная ручка');
test.key('KeyB');
const name = app.actions.list().find(action => action.id === 'pen.fountain').title;
const option = [...app.panels.brush.el.querySelectorAll('label.check')]
  .find(el => el.textContent === name)?.querySelector('input');
if (!option || option.checked) throw new Error('Начальное значение галочки перьевой ручки');
option.click();
if (!app.settings.pen.fountain || !option.checked) throw new Error('Галочка не включила перьевую ручку');
test.key('KeyI');
if (app.settings.pen.fountain || option.checked) throw new Error('I не выключила режим или не обновила галочку');
test.key('KeyB');
for (const [column, fountain] of [false, true].entries()) {
  const x = rect.x + 26 + column * 400, y = rect.y;
  if (fountain) test.key('KeyI');
  if (app.settings.pen.fountain !== fountain) throw new Error('Неверный режим ручки');
  label(fountain ? 'Перьевая ручка' : 'Обычная ручка', x);
  words.push(write(word, x + 1, y + 9, 1.80, 7.3));
  write(word, x, y + 161, .72, 2.6);
  write(loops, x + 212, y + 178, .78, 3.2);
}
test.pointer('pointermove', rect.x + rect.width + 30, rect.y + rect.height + 30, 0, 'pen', { buttons: 0 });
await test.idle();
await test.shot('comparison', rect);
if (app.doc.size !== 6) throw new Error('В образце ожидалось шесть рукописных штрихов');
const stored = await app.files.worker.run('native', await app.files.worker.run('svg', app.files.snapshot()));
for (const original of app.doc.values()) {
  const copy = stored.objects.find(o => o.id === original.id);
  if (!copy || !copy.pts.every((p,i) => p === original.pts[i]) || copy.pts.length !== original.pts.length) {
    throw new Error('Изменилась геометрия после открытия SVG');
  }
}
const measure = object => {
  const widths = Array.from(object.pts).filter((_, i) => i % 3 === 2).sort((a,b) => a-b);
  return { thin: widths[Math.floor(widths.length * .1)], thick: widths[Math.floor(widths.length * .9)] };
};
const [round, fountain] = words.map(measure);
if (fountain.thin > .6 * round.thin || fountain.thick < 1.15 * round.thick) {
  throw new Error('При одинаковом движении перьевая ручка потеряла контраст');
}
app.selectTool('marker', false);
test.key('KeyI');
if (app.tool.id !== 'marker' || !app.settings.pen.fountain) throw new Error('I изменила режим у маркера');
return { ok: true, objects: app.doc.size, round, fountain };
