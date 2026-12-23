// Касания Wacom, короткие и широкие штрихи. Сравниваем живой слой с чернилами на плитках.
const {app, test} = window.__phaint;
const assert = (ok, message) => { if (!ok) throw new Error(message); };
const live = document.querySelector('#live').getContext('2d');
const scene = document.querySelector('#scene').getContext('2d');
const dpr = app.view.dpr;
app.selectTool('pen');
app.view.reset();
app.settings.grid.enabled = false;
app.settings.input.predict = false;
app.settings.sharedStyle.color = '#315ca8';
Object.assign(app.settings.pen, {color: '#315ca8', pressure: .85, curve: 0, speed: 0, smoothing: .3, taper: 0});
app.settingsChanged();
await test.idle();

function ink(ctx, rect) {
  const {data} = ctx.getImageData(rect.x*dpr, rect.y*dpr, rect.width*dpr, rect.height*dpr);
  const mask = new Uint8Array(data.length/4);
  for (let i = 0; i < mask.length; i++) mask[i] = ctx === live ? data[4*i+3] >= 128 : data[4*i] <= 152;
  return mask;
}

const changes = [];
async function lift(x, y, rect, shot) {
  await test.frames(2);
  const before = ink(live, rect);
  if (shot) await test.shot('before-release', rect);
  test.pointer('pointerup', x, y, 0);
  await test.idle();
  const after = ink(scene, rect);
  const stride = rect.width*dpr;
  let area = 0, changed = 0;
  for (let i = 0; i < after.length; i++) {
    area += after[i];
    if (before[i] === after[i]) continue;
    changed++;
    // У плиток и живого Canvas различается субпиксельное сглаживание.
    const other = before[i] ? after : before;
    assert([1, -1, stride, -stride, stride+1, stride-1, 1-stride, -1-stride].some(d => other[i+d]),
      `При отрыве граница сместилась больше пикселя устройства в (${x}, ${y})`);
  }
  assert(area > 0, 'Перо оставило след после отрыва');
  changes.push(changed);
  if (shot) await test.shot('after-release', rect);
  return [...app.doc.values()].at(-1);
}

// Тап и крошечные движения при одинаковом слабом нажиме. На сильном нажиме большой
// круг поглощает соседние маленькие следы у обоих концов короткого движения.
for (const [i, dx] of [0, .35, 2.4, 3.8].entries()) {
  const x = 225 + 95*i, y = 145;
  app.settings.pen.width = 80;
  test.pointer('pointerdown', x, y, .09);
  if (dx) test.pointer('pointermove', x+dx, y, .09);
  const o = await lift(x+dx, y, {x: x-30, y: y-30, width: 65, height: 60});
  assert((dx ? o.pts.length >= 6 : o.pts.length === 3) && o.pts[2] < 16, 'Лёгкое движение стало полной точкой');
}
const x = 640, y = 145;
app.settings.pen.smoothing = 0;
test.pointer('pointerdown', x, y, .09);
for (const [dx, p] of [[1,.8], [2,.95], [3,.95], [4,.3], [5,.09]]) test.pointer('pointermove', x+dx, y, p);
const dab = await lift(x+5, y, {x: x-76, y: y-76, width: 158, height: 152});
let widest = 2;
for (let i = 5; i < dab.pts.length; i += 3) if (dab.pts[i] > dab.pts[widest]) widest = i;
const cx = x + dab.pts[widest-2], radius = dab.pts[widest]/2;
for (let i = 0; i < 72; i++) {
  const a = i*Math.PI/36;
  for (const delta of [-1.5, 1.5]) {
    const px = Math.floor((cx+(radius+delta)*Math.cos(a))*dpr), py = Math.floor((y+(radius+delta)*Math.sin(a))*dpr);
    assert((scene.getImageData(px, py, 1, 1).data[0] < 152) === (delta < 0), 'На коротком штрихе выступ или выемка');
  }
}

// Держим широкий нажим, слегка чередуя высоту и давление отдельных отсчётов.
app.settings.pen.width = 90;
const row = 350;
test.pointer('pointerdown', 225, row, .09);
for (let i = 1; i <= 160; i++) {
  const sign = i%2 ? 1 : -1;
  test.pointer('pointermove', 225+3*i, row+sign*.02, .8+.045*Math.cos(i*Math.PI/3));
}
const rect = {x: 140, y: 256, width: 655, height: 186};
const broad = await lift(705, row-.02, rect, true);
const wide = ink(scene, rect), pitch = rect.width*dpr;
let topMin = Infinity, topMax = -Infinity, bottomMin = Infinity, bottomMax = -Infinity;
for (let col = 220*dpr; col < 420*dpr; col++) {
  let top = 0, bottom = rect.height*dpr-1;
  while (top <= bottom && !wide[top*pitch+col]) top++;
  while (bottom >= top && !wide[bottom*pitch+col]) bottom--;
  assert(top <= bottom, 'Разрыв внутри широкого штриха');
  topMin = Math.min(topMin, top); topMax = Math.max(topMax, top);
  bottomMin = Math.min(bottomMin, bottom); bottomMax = Math.max(bottomMax, bottom);
}
const ripple = Math.max(topMax-topMin, bottomMax-bottomMin)/dpr;
assert(ripple <= 1, `Неровность края на участке постоянного нажима ${ripple} px`);
const inside = scene.getImageData(340*dpr, (row-65)*dpr, 230*dpr, 130*dpr).data;
for (let i = 0; i < inside.length; i += 4) assert(inside[i] === 49, 'Просвет внутри широкого штриха');

// Та же проверка отрыва с включённым сужением при двух толщинах и сглаживании.
for (const [width, y] of [[4, 510], [65, 640]]) {
  Object.assign(app.settings.pen, {width, taper: .11, smoothing: .3});
  test.pointer('pointerdown', 225, y, .09);
  for (let i = 1; i <= 65; i++) test.pointer('pointermove', 225+7*i, y+5*Math.sin(i/15), Math.min(.95, .09+i*.05));
  await lift(680, y+5*Math.sin(65/15), {x: 155, y: y-70, width: 600, height: 140});
}

Object.assign(app.settings.pen, {width: 4, taper: 0, smoothing: 0});
test.pointer('pointerdown', 830, 145, .15);
for (let i = 1; i <= 32; i++) {
  const a = i*Math.PI/16;
  test.pointer('pointermove', 828+2*Math.cos(a), 145+2*Math.sin(a), .15);
}
const circle = await lift(830, 145, {x: 815, y: 130, width: 30, height: 30});
assert(circle.pts.length > 9 && circle.pts.every((v, i) => i%3 !== 2 || v < 1.21), 'Оборот изменил режим кисти');
app.undo(); assert(!app.doc.get(circle.id), 'Оборот отменяется одним шагом');
app.redo(); assert(app.doc.get(circle.id) === circle, 'Повтор восстановил оборот');
const saved = await app.files.worker.run('native', await app.files.worker.run('svg', app.files.snapshot()));
for (const o of app.doc.values()) {
  const copy = saved.objects.find(copy => copy.id === o.id);
  assert(copy?.brush === 'round', 'SVG сохранил круглую кисть');
  const pts = copy.pts;
  assert(pts?.length === o.pts.length && pts.every((v, i) => v === o.pts[i]), 'SVG изменил траекторию или нажим');
}
app.selectTool('eraser');
await test.pen([[465, row-90, .5], [465, row+90, .5]]);
const pieces = [...app.doc.values()].filter(o => o.ox === broad.ox && o.oy === broad.oy);
assert(!app.doc.get(broad.id) && pieces.length === 2 && pieces.every(o => o.brush === 'round'), 'Обе части штриха сохраняют кисть');
app.undo();
await test.idle();
await test.shot('strokes', {x: 130, y: 60, width: 760, height: 660});
return {ok: true, strokes: app.doc.size, changedPixels: changes, edgeRipplePx: ripple};
