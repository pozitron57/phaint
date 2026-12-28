// Тесты ядра: контур штриха, сборка штриха, сглаживание, упрощение, документ, хоткеи, настройки.
// Запуск: npm test (Node исполняет .ts напрямую).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Actions, comboLabel, comboOf, normalizeCombo } from '../src/core/actions.ts';
import { type PenSettings, PEN_MIN, PEN_MAX, PEN_CURVE_LIMIT, penRange, setPenRange, setThinRatio, thinRatio, penWidth, stepPenRange, stepWidth } from '../src/core/brush.ts';
import { Doc } from '../src/core/doc.ts';
import { PointFilter } from '../src/core/filter.ts';
import { History } from '../src/core/history.ts';
import { loopArea, penOutline, strokeOutline } from '../src/core/outline.ts';
import { defaultSettings, mergeSettings } from '../src/core/settings.ts';
import { simplify, simplifyTail } from '../src/core/simplify.ts';
import { StrokeBuilder } from '../src/core/stroke-builder.ts';
import { makeStroke } from '../src/core/types.ts';

const pen = (over: Partial<PenSettings> = {}): PenSettings => ({ ...defaultSettings().pen, ...over });
const identity = (x: number, y: number) => ({ x, y });

function bounds(loops: Float32Array[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of loops) {
    for (let i = 0; i < p.length; i += 2) {
      minX = Math.min(minX, p[i]);
      maxX = Math.max(maxX, p[i]);
      minY = Math.min(minY, p[i + 1]);
      maxY = Math.max(maxY, p[i + 1]);
    }
  }
  return { minX, minY, maxX, maxY };
}

test('контур: точка — один диск нужного радиуса', () => {
  const loops = strokeOutline([10, 20, 4]);
  assert.equal(loops.length, 1);
  const b = bounds(loops);
  assert.ok(Math.abs(b.maxX - b.minX - 4) < 0.3, 'ширина диска около 4');
  assert.ok(Math.abs((b.minX + b.maxX) / 2 - 10) < 1e-3);
});

test('контур: прямой отрезок — одна лента вокруг оси', () => {
  const loops = strokeOutline([0, 0, 4, 10, 0, 4]);
  assert.equal(loops.length, 1);
  assert.equal(loops[0].length, (2 * 2 + 2 * 7) * 2);
  const b = bounds(loops);
  assert.ok(Math.abs(b.maxY - 2) < 0.1 && Math.abs(b.minY + 2) < 0.1, 'полуширина 2');
  assert.ok(b.minX < -1.9 && b.maxX > 11.9, 'круглые концы выступают на радиус');
});

test('контур: все петли одной ориентации и без NaN', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 200; k++) {
    const n = 2 + Math.floor(rnd() * 40);
    const pts: number[] = [];
    let x = 0;
    let y = 0;
    for (let i = 0; i < n; i++) {
      pts.push(x, y, 0.5 + rnd() * 6);
      x += (rnd() - 0.5) * 8;
      y += (rnd() - 0.5) * 8;
    }
    for (const loop of strokeOutline(pts)) {
      assert.ok(loop.every(Number.isFinite), 'конечные координаты');
      assert.ok(loopArea(loop) < 0, 'ориентация петли');
    }
  }
});

test('контур: острый угол рвёт ленту, совпадающие точки не ломают', () => {
  assert.ok(strokeOutline([0, 0, 3, 20, 0, 3, 0, 1, 3]).length >= 2);
  const same = strokeOutline([5, 5, 2, 5, 5, 3, 5, 5, 1]);
  assert.equal(same.length, 1);
  assert.ok(same[0].every(Number.isFinite));
  assert.ok(strokeOutline([0, 0, 2, 0, 0, 2, 10, 0, 2])[0].every(Number.isFinite));
});

test('контур: второй кусок после разворота использует свои длины и направления', () => {
  // После уплотнения во втором куске пять точек, столько же, сколько во всей исходной оси.
  const pts = Float32Array.of(0,0,2, 12,0,2, 30,0,2, 20,0,2, 14,2,2);
  const first = strokeOutline(pts, 3, false, true);
  const second = strokeOutline(pts.subarray(6), undefined, true, false);
  assert.deepEqual(strokeOutline(pts, undefined, false, false), [...first, ...second]);
});

test('толщина: нажатие и скорость', () => {
  const range = {min: 2, max: 10};
  for (const curve of [-PEN_CURVE_LIMIT, -1, -.7, 0, .7, 1, PEN_CURVE_LIMIT]) {
    assert.equal(penWidth(range, curve, 0), range.min);
    assert.equal(penWidth(range, curve, 1), range.max);
    let previous = 0;
    for (let i = 0; i <= 100; i++) {
      const width = penWidth(range, curve, i/100);
      const fast = penWidth(range, curve, i/100, 1, 3000);
      assert.ok(width >= previous && fast >= range.min && fast <= width);
      if (i > 10 && i <= 90) assert.ok(width > previous);
      previous = width;
    }
  }
  assert.equal(penWidth(range, 0, .5), 6);
  assert.ok(penWidth(range, -.7, .5) > 6 && penWidth(range, .7, .5) < 6);
  assert.equal(penWidth(range, 0, .5, 1, 3000), 3.6);
  assert.equal(penWidth({min: 4, max: 4}, 1, .9, 1, 3000), 4);
});

test('жёсткость D: при любом положении доступны обе толщины, в середине отклик линейный', () => {
  const range = {min: 1.54, max: 6.6};
  const steps = PEN_CURVE_LIMIT * 50;
  for (let i = -steps; i <= steps; i++) {
    const curve = i / 50;
    assert.equal(penWidth(range, curve, Math.fround(.1)), range.min);
    assert.equal(penWidth(range, curve, Math.fround(.9)), range.max);
    if (i > -steps) assert.ok(penWidth(range, curve, .5) < penWidth(range, (i-1)/50, .5));
  }
  assert.ok(Math.abs(penWidth(range, 0, .3) - 2.805) < 1e-9);
  assert.ok(Math.abs(penWidth(range, 0, .7) - 5.335) < 1e-9);
  assert.ok(Math.abs(penWidth(range, -PEN_CURVE_LIMIT, .2) - 3.21) < .001);
  assert.ok(Math.abs(penWidth(range, PEN_CURVE_LIMIT, .8) - 4.93) < .001);
  for (const dir of [-1, 1]) {
    const s = mergeSettings({version:18,pen:{curve:3*dir},fountain:{curve:3*dir}});
    assert.equal(s.pen.curve, PEN_CURVE_LIMIT*dir);
    assert.equal(s.fountain.curve, PEN_CURVE_LIMIT*dir);
    assert.deepEqual(mergeSettings(s), s);
  }
});

test('жёсткость D и F: равномерный шаг при среднем нажиме и плавный выход на границы', () => {
  const range = {min: 0, max: 1};
  const steps = PEN_CURVE_LIMIT * 50;
  for (let i = -steps; i <= steps; i++) {
    const width = (p: number) => penWidth(range, i/50, p);
    assert.ok(Math.abs(width(.5) - (.5 - .375*i/steps)) < 1e-12);
    // При любом положении 1 % нажима даёт не больше 3,75 % размаха.
    for (let j = 10; j < 90; j++) {
      const delta = width((j+1)/100) - width(j/100);
      assert.ok(delta > 0 && delta <= .0375);
      assert.ok(Math.abs(width(j/100) + penWidth(range, -i/50, 1-j/100) - 1) < 1e-12);
    }
  }
});

test('границы толщины ручки: старые настройки, независимость, одинаковые значения и крайние размеры', () => {
  const settings = mergeSettings({version: 15, pen: {width: 4.6, pressure: .8, curve: .7, speed: .6}});
  const p = settings.pen;
  assert.deepEqual(penRange(p), {min: .92, max: 8.28});
  assert.equal(p.curve, .7);
  assert.ok(Math.abs(penWidth(penRange(p), p.curve, .5) - 3.527) < .001);
  assert.deepEqual(penRange(mergeSettings({version: 15, pen: {width: 4, pressure: 1}}).pen), {min: .48, max: 8});
  for (const [min,max] of [[.92, 8.28], [2, 2], [PEN_MIN, PEN_MAX], [.2, .22], [100, 110]]) {
    setPenRange(p, min, max);
    assert.deepEqual(penRange(p), {min, max});
    assert.deepEqual(mergeSettings(settings), settings);
  }
  for (let i=0; i<1000; i++) setPenRange(p, .05 + i/100, penRange(p).max);
  assert.equal(penRange(p).max, 110);
  setPenRange(p, 1.5, 8);
  stepPenRange(p, 1);
  assert.deepEqual(penRange(p), {min: 1.65, max: 8.8});
  stepPenRange(p, -1);
  assert.deepEqual(penRange(p), {min: 1.5, max: 8});
  setPenRange(p, PEN_MIN, PEN_MAX);
  stepPenRange(p, -1);
  assert.equal(penRange(p).min, PEN_MIN);
  assert.ok(penRange(p).max < PEN_MAX);
  setPenRange(p, PEN_MIN, PEN_MAX);
  stepPenRange(p, 1);
  assert.equal(penRange(p).max, PEN_MAX);
  assert.ok(penRange(p).min > PEN_MIN);
});

test('шаг клавиш толщины у инструментов с одной толщиной', () => {
  assert.ok(stepWidth(2.6, 1) > 2.6 && stepWidth(2.6, -1) < 2.6);
  assert.equal(stepWidth(2.8, 1), 3.1);
  assert.equal(stepWidth(2.85, 1), 3.15);
  assert.equal(stepWidth(2.8, -1), 2.55);
  assert.equal(stepWidth(2.85, -1), 2.6);
  assert.ok(stepWidth(0.3, -1) >= 0.3 && stepWidth(60, 1) <= 60);
});

test('толщина: прежние диапазоны, дробные и целые настройки профиля', () => {
  assert.deepEqual(penRange(defaultSettings().pen), {min: 1.4, max: 6});
  assert.deepEqual(penRange(defaultSettings().fountain), {min: 2.2, max: 5.6});
  const settings = mergeSettings({line: {width: 2.8}, arrow: {width: 2.85}, pen: {width: .3},
    eraser: {width: 119.5}, marker: {width: 240}, ellipse: {width: 75.5}, sine: {width: 3}});
  assert.deepEqual([settings.line, settings.arrow, settings.pen, settings.eraser, settings.marker, settings.ellipse, settings.sine]
    .map(tool => tool.width), [2.8, 2.85, .3, 119.5, 240, 60, 3]);
  assert.deepEqual(mergeSettings(settings), settings);
});

test('сборка штриха: волна, точка, нажим', () => {
  const b = new StrokeBuilder(pen(), identity, 1, 100, 100);
  for (let i = 0; i <= 80; i++) b.add(100 + i * 4, 100 + Math.sin(i / 6) * 30, 0.2 + 0.6 * Math.abs(Math.sin(i / 10)), i * 7.5);
  assert.ok(penOutline(b.previewPoints()).length >= 1);
  const pts = b.finish();
  assert.ok(pts && pts.length % 3 === 0 && pts.length / 3 > 10);
  const last = pts.length - 3;
  assert.ok(Math.abs(pts[last] - 320) < 1 && Math.abs(pts[last + 1] - Math.sin(80 / 6) * 30) < 1.5, 'штрих доходит до точки отрыва');
  for (let i = 2; i < pts.length; i += 3) assert.ok(pts[i] > 0.3 && pts[i] < 6);

  const dot = new StrokeBuilder(pen(), identity, 1, 5, 5);
  dot.add(5, 5, 0.05, 0);
  const d = dot.finish();
  assert.ok(d && d.length === 3 && d[2] < pen().width, 'лёгкое касание даёт тонкую точку');

  const light = new StrokeBuilder(pen(), identity, 1, 0, 0);
  const hard = new StrokeBuilder(pen(), identity, 1, 0, 0);
  for (let i = 0; i <= 20; i++) {
    light.add(i * 5, 0, 0.1, i * 8);
    hard.add(i * 5, 0, 0.95, i * 8);
  }
  const lw = light.finish() as Float32Array;
  const hw = hard.finish() as Float32Array;
  assert.ok(hw[hw.length - 1] > lw[lw.length - 1] * 1.5);
});

test('сглаживание: выключено — точка в точку, включено — гасит дрожь', () => {
  const off = new PointFilter();
  off.configure(0);
  assert.deepEqual(off.filter(1, 2, 0), { x: 1, y: 2 });
  assert.deepEqual(off.filter(5, 7, 8), { x: 5, y: 7 });

  const on = new PointFilter();
  on.configure(0.5);
  let raw = 0;
  let out = 0;
  for (let i = 0; i < 200; i++) {
    const jitter = i % 2 ? 0.5 : -0.5;
    const p = on.filter(100 + jitter, 100, i * 7.5);
    raw += Math.abs(jitter);
    if (i > 20) out += Math.abs(p.x - 100);
  }
  assert.ok(out < raw * 0.4, 'дрожь на месте заметно меньше');
  // Быстрое движение: отставание ограничено.
  const fast = new PointFilter();
  fast.configure(0.25);
  let p = { x: 0, y: 0 };
  for (let i = 0; i < 60; i++) p = fast.filter(i * 10, 0, i * 7.5);
  assert.ok(590 - p.x < 4, `отставание ${590 - p.x} px`);
});

test('упрощение: прямая сжимается, угол и перепад толщины остаются', () => {
  const line: number[] = [];
  for (let i = 0; i <= 20; i++) line.push(i, 0, 2);
  assert.equal(simplify(line, 0.1).length, 6);
  const corner = simplify([0, 0, 2, 5, 0, 2, 10, 0, 2, 10, 5, 2, 10, 10, 2], 0.1);
  assert.equal(corner.length, 9);
  const bump = simplify([0, 0, 2, 5, 0, 4, 10, 0, 2], 0.1);
  assert.equal(bump.length, 9);
});

test('последний шаг сохраняет нажим и исходную точность координат', () => {
  const seen = [0, 0, 1, .1, 0, 1, .2, 0, 1];
  const points = [...seen, .3, 0, 1.05, .4, 0, 1.1, .5, 0, 1.05, .6, 0, 1];
  simplifyTail(points, seen.length/3 - 1, .04);
  assert.deepEqual(points, [...seen, .4, 0, 1.1, .6, 0, 1]);
});

test('документ: запрос по области, отмена, признак «поверх»', () => {
  const doc = new Doc();
  const history = new History(doc);
  const changes: boolean[] = [];
  doc.onChange((c) => changes.push(c.top));
  const mk = (x: number) => makeStroke(doc.nextId(), doc.topZ(), x, 0, Float32Array.from([0, 0, 2, 10, 0, 2]), '#000');
  const a = mk(0);
  history.commit({ added: [a], removed: [] });
  const b = mk(1000);
  history.commit({ added: [b], removed: [] });
  assert.equal(doc.size, 2);
  assert.deepEqual(doc.query({ minX: -5, minY: -5, maxX: 20, maxY: 5 }).map((o) => o.id), [a.id]);
  assert.equal(doc.query({ minX: 400, minY: -5, maxX: 500, maxY: 5 }).length, 0);
  assert.ok(history.undo());
  assert.equal(doc.size, 1);
  assert.ok(history.redo());
  assert.equal(doc.size, 2);
  history.commit({ added: [], removed: [a] });
  assert.ok(history.undo(), 'возврат стёртого');
  // Повтор возвращает объект с прежним z, поэтому идёт обычным путём (перерисовка плиток), а не «поверх».
  assert.deepEqual(changes, [true, true, false, false, false, false]);
  assert.ok(history.canUndo && history.canRedo);
});

test('хоткеи: сочетания, повтор, переопределения', () => {
  const key = (code: string, mods: Partial<{ ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean; repeat: boolean }> = {}) => ({
    code,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    ...mods,
  });
  assert.equal(comboOf(key('KeyE', { metaKey: true, shiftKey: true })), 'Shift+Cmd+KeyE');
  assert.equal(normalizeCombo('Cmd+Shift+KeyE'), 'Shift+Cmd+KeyE');
  assert.equal(comboLabel('Cmd+Shift+KeyE'), '⇧⌘E');
  assert.equal(comboLabel('F11'), 'F11');
  assert.equal(comboLabel('Digit1'), '1');

  const log: string[] = [];
  const a = new Actions();
  a.register({ id: 'pen', title: 'Ручка', keys: ['Digit1', 'Cmd+Shift+KeyD'], run: () => log.push('pen') });
  a.register({ id: 'thin', title: 'Тоньше', keys: ['F1'], repeat: true, run: () => log.push('thin') });
  assert.ok(a.handle(key('Digit1')));
  assert.ok(a.handle(key('KeyD', { metaKey: true, shiftKey: true })));
  assert.ok(!a.handle(key('KeyD')));
  assert.ok(a.handle(key('Digit1', { repeat: true })), 'удержание гасится, но действие не повторяется');
  assert.ok(a.handle(key('F1', { repeat: true })));
  assert.deepEqual(log, ['pen', 'pen', 'thin']);
  a.setOverrides({ pen: ['KeyP'] });
  assert.ok(!a.handle(key('Digit1')) && a.handle(key('KeyP')));
  assert.equal(a.hint('pen'), 'P');
});

test('настройки: слияние отбрасывает мусор', () => {
  const s = mergeSettings({ pen: { width: 5, color: 12, smoothing: 'x' }, grid: { step: 40 }, palette: ['#111'], keys: { 'tool.pen': ['KeyP'], bad: 5 }, extra: 1 });
  const d = defaultSettings();
  assert.equal(s.pen.width, 5);
  assert.equal(s.pen.color, d.pen.color);
  assert.equal(s.pen.smoothing, d.pen.smoothing);
  assert.equal(s.writingTool, 'pen');
  assert.equal(s.grid.step, 40);
  assert.deepEqual(s.palette, d.palette);
  assert.deepEqual(s.keys, { 'tool.pen': ['KeyP'] });
  assert.deepEqual(mergeSettings(null), d);
});

test('прежний флажок и назначение I переходят в отдельный пресет пера один раз', () => {
  const keys = {'pen.fountain': ['KeyJ']};
  const pen = {fountain: true, width: 3.15, pressure: .53, curve: .70, taper: .07, speed: .60, color: '#743151'};
  const s = mergeSettings({version: 14, pen, keys});
  assert.equal(s.writingTool, 'fountain');
  const {curve} = s.fountain;
  assert.ok(Math.abs(penWidth({min:0, max:1}, curve, .5) - .5**1.2) < 1e-12);
  assert.deepEqual(s.fountain, {...defaultSettings().fountain, width: 3.15, pressure: .53, curve, color: '#743151'});
  assert.equal(s.pen.taper, .07);
  assert.deepEqual(s.keys, {'tool.fountain': ['KeyJ']});
  s.pen.width = 12;
  s.fountain.slant = -32;
  s.fountain.contrast = .91;
  assert.deepEqual(mergeSettings(s), s);
  const explicit = mergeSettings({version: 14, keys: {...keys, 'tool.fountain': []}});
  assert.deepEqual(explicit.keys, {'tool.fountain': []});
  const bounded = mergeSettings({fountain: {width: .01, contrast: 4, slant: -90, pressure: -1}});
  assert.deepEqual(bounded.fountain, {...defaultSettings().fountain, width: .3, contrast: 1, slant: -45, pressure: 0, curve});
});

test('единое перо F наследует настройки активного пера v17, цвет и рисунок линии', () => {
  const {fountain} = defaultSettings();
  assert.ok(Math.abs(thinRatio(fountain) - .2) < 1e-9);
  assert.deepEqual([fountain.curve, fountain.slant, fountain.smoothing], [.16, 20, .51]);
  const style = {color:'#ba4523', dashed:true, dashGap:5};
  const old = {...fountain, ...style, slant:15, smoothing:.41};
  setPenRange(old, 2.2, 9);
  setThinRatio(old, .18);
  const custom = {...old, slant:-10, curve:-.34};
  const script = {enabled:false, slant:21, curve:.86, smoothing:.63, width:2, pressure:.4, contrast:.6};
  const migrate = (nib:typeof old, enabled:boolean) => mergeSettings({
    version:17, writingTool:'fountain', fountain:nib, calligraphy:{...script, enabled},
  });
  const updated = migrate(old, false);
  assert.deepEqual(updated.fountain, {...fountain, ...style});
  assert.deepEqual(migrate(custom, false).fountain, custom);
  const active = migrate(custom, true);
  assert.deepEqual(active.fountain, {...fountain, ...style, slant:21, curve:.86, smoothing:.63, width:2, pressure:.4, contrast:.6});
  assert.equal(active.writingTool, 'fountain');
  assert.equal(active.version, 18);
  assert.ok(!('calligraphy' in active));
  assert.deepEqual(mergeSettings({...active, calligraphy:{enabled:true, curve:-1}}), active);
  assert.deepEqual(mergeSettings({...updated, fountain:old}).fountain, old);
  const invalid = mergeSettings({version:17, calligraphy:{enabled:true,contrast:2,slant:-70,smoothing:3,pressure:1,width:800}});
  assert.deepEqual([invalid.fountain.slant,invalid.fountain.contrast,invalid.fountain.smoothing],[-45,1,1]);
  assert.deepEqual(penRange(invalid.fountain),{min:.05,max:216});
});

test('цвет и штрих: перенос старых пресетов и независимое сохранение обоих режимов', () => {
  const s = mergeSettings({
    version: 10,
    pen: { width: 7, color: '#4d9160', dashed: true, dashGap: 9, round: false },
    arrow: { width: 6, color: '#aa3322', dotted: true, dashed: true, dotSpacing: 28 },
    hyperbola: { width: 4, color: '#654321', dashLength: 8 },
  });
  assert.equal(s.stylePerTool, false);
  assert.deepEqual(s.sharedStyle, { ...defaultSettings().sharedStyle, color: '#79ad65', dashed: true, dashGap: 9, round: false });
  assert.equal(s.coordinates.color, s.arrow.color);
  assert.equal(s.coordinates.dotSpacing, 20);
  assert.equal(s.adiabat.color, s.hyperbola.color);
  assert.equal(s.adiabat.dashLength, 8);
  for (const style of [s.sharedStyle, s.coordinates, s.adiabat]) assert.ok(!('width' in style));

  s.stylePerTool = true;
  s.sharedStyle.color = '#ffffff';
  s.coordinates.dotSpacing = 3;
  s.adiabat.dashLength = 2;
  assert.equal(s.pen.color, '#79ad65');
  assert.equal(s.arrow.dotSpacing, 20);
  assert.equal(s.hyperbola.dashLength, 8);
  assert.deepEqual(mergeSettings(JSON.parse(JSON.stringify(s))), s);
});

test('цикл цветов: прежние настройки, разная длина и точные оттенки после записи', () => {
  const defaults=defaultSettings().colorCycle;
  assert.deepEqual(mergeSettings({version:13}).colorCycle,defaults);
  assert.deepEqual(mergeSettings({colorCycle:[null,'white']}).colorCycle,defaults);
  for(const colors of [['#4d9160'],['#abcdef','#444444','#abcdef','#111111','#000000']]){
    const profile={...defaultSettings(),colorCycle:colors.map(c=>c.toUpperCase())};
    profile.sharedStyle.color=colors[0];
    const merged=mergeSettings(profile);
    assert.deepEqual(merged.colorCycle,colors);
    assert.equal(merged.sharedStyle.color,colors[0]);
    assert.deepEqual(mergeSettings(merged),merged);
  }
});
