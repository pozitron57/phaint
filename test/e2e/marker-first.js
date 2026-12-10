// Первый маркер пересекает готовую плитку с пером и соседнюю пустую плитку.
// На первом кадре после отрыва проверяем чернила, белый фон и сетку.
const {app, test} = window.__phaint;
const assert = (ok, message) => { if (!ok) throw new Error(message); };
const {view} = app, dpr = view.dpr, tile = 512 / dpr;
view.restore({x: view.width / dpr / 2, y: view.height / dpr / 2, scale: 1, rotSteps: 0});
app.settings.grid.enabled = true;
app.settings.grid.step = 24;
const y = 151, crossing = Math.round(tile * .65);
app.chooseColor('#000000');
app.settings.pen.width = 12;
await test.pen([[crossing, y - 35, .8], [crossing, y + 35, .8]]);
await test.idle();
const live = document.querySelector('#live'), scene = document.querySelector('#scene').getContext('2d');
const xs = [crossing, 149, 144, Math.ceil((tile + 12) / 24) * 24];
const pixels = () => xs.map(x => Array.from(scene.getImageData(x * dpr, y * dpr, 1, 1).data));
const before = pixels();
assert(before[0][0] === 0 && before[1][0] === 255 && before[2][0] < 255 && before[3][0] < 255, 'Образцы пера, бумаги и сетки');
const ink = [32, 192, 96];
test.key('Digit4');
app.chooseColor('#20c060');
app.settings.marker.opacity = .5;
const query = app.doc.query.bind(app.doc);
let queries = 0;
app.doc.query = box => { queries++; return query(box); };
const start = 119, end = tile + 80;
test.pointer('pointerdown', start, y, .5);
await test.frames(1);
assert(live.getContext('2d').getImageData(start * dpr, y * dpr, 1, 1).data[3] === 128, 'Маркер виден при первом касании');
test.pointer('pointermove', end, y, .5);
await test.shot('preview', {x: 92, y: y - 42, width: end - 65, height: 84});
test.pointer('pointerup', end, y, 0);
await test.frames(1);
const committed = pixels();
assert(queries === 0, 'Для первого маркера повторно запрошены объекты под готовой плиткой');
app.doc.query = query;
for (let i = 0; i < xs.length; i++) {
  for (let c = 0; c < 3; c++) {
    const expected = before[i][c] * (.5 + .5 * ink[c] / 255);
    assert(Math.abs(committed[i][c] - expected) <= 2, 'Неверное смешивание после отрыва на x=' + xs[i]);
  }
}
await test.shot('committed', {x: 92, y: y - 42, width: end - 65, height: 84});
app.undo(); await test.idle();
assert(JSON.stringify(pixels()) === JSON.stringify(before), 'Отмена первого маркера');
app.redo(); await test.idle();
assert(JSON.stringify(pixels()) === JSON.stringify(committed), 'Повтор первого маркера');
app.settings.grid.enabled = false; app.renderer.invalidateScene(); await test.idle();
assert(pixels()[3][0] === committed[1][0], 'Под маркером обновилась сетка');
test.key('Digit4');
assert(getComputedStyle(live).mixBlendMode === 'multiply', 'Повтор 4 сохраняет маркер');
test.key('KeyD');
assert(getComputedStyle(live).mixBlendMode === 'normal', 'У ручки обычное наложение');
return {queries, before, committed};
