// Сценарий с test/offscreen-cursor.cjs: проверяем PNG, который Chromium передал
// оболочке после ухода пера, до следующего физического движения.
const { app, test } = window.__phaint;
const live = document.querySelector('#live');
const input = event => window.phaintNative.testKeys('input', { input: event });
const hover = type => input({ type, x: 240, y: 170 });
const tab = async () => {
  await input({ type: 'keyDown', keyCode: 'Tab' });
  await input({ type: 'keyUp', keyCode: 'Tab' });
};
const assert = (ok, message) => { if (!ok) throw new Error(message); };
const samples = document.createElement('div');
async function expectCursor(color) {
  let previous;
  const expected = parseInt(color.slice(1), 16);
  for (let i = 0; i < 120; i++) {
    const url = window.testSystemCursor;
    if (url?.startsWith('data:image/png') && url !== previous) {
      previous = url;
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let p = 0; p < pixels.length; p += 4) {
        const rgb = (pixels[p] << 16) | (pixels[p+1] << 8) | pixels[p+2];
        if (pixels[p+3] === 255 && rgb === expected) { samples.append(image); return; }
      }
    }
    await test.sleep(10);
  }
  throw new Error('В системном курсоре не появился цвет ' + color);
}
await hover('mouseMove');
await expectCursor(app.currentColor);
const colors = app.settings.colorCycle;
for (const color of [...colors.slice(1), colors[0]]) {
  await hover('mouseLeave');
  for (let i = 0; i < 100 && live.matches(':hover'); i++) await test.sleep(10);
  assert(!live.matches(':hover'), 'Chromium получил уход указателя');
  await tab();
  await expectCursor(color);
  assert(app.doc.size === 0 && !app.input.drawing, 'Смена цвета сохранила пустой холст');
}
// Во время штриха клавиша меняет чернила без дополнительного отсчёта мыши.
let moves = 0;
live.addEventListener('pointermove', () => moves++);
test.pointer('pointerdown', 240, 170, .6);
await tab();
await test.sleep(100);
assert(app.input.drawing && !moves, 'Смена цвета во время контакта не прервала штрих');
test.pointer('pointerup', 240, 170, 0);
assert(app.doc.size === 1, 'Отрыв сохранил один штрих');
// В той же экранной точке поверх холста может оказаться элемент интерфейса.
const button = document.createElement('button');
button.style.cssText = 'position:fixed;left:220px;top:150px;width:50px;height:50px;cursor:pointer';
document.body.append(button);
await hover('mouseLeave');
await tab();
for (let i = 0; i < 100 && window.testSystemCursor !== 'hand'; i++) await test.sleep(10);
assert(window.testSystemCursor === 'hand', 'Над кнопкой остался её системный курсор');
button.remove();
samples.style.cssText = 'position:fixed;left:100px;top:80px;display:flex;gap:12px;padding:12px;background:white';
document.body.append(samples);
await test.shot('rings', { x: 96, y: 76, width: 240, height: 75 });
return { colors, strokes: app.doc.size };
