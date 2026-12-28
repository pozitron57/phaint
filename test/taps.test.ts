// Касание, короткие движения, огибающая круглой кисти и совпадение штриха до и после отрыва.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PEN_CURVE_LIMIT, penRange, penWidth, setPenRange, smoothPenPressure, type PenSettings } from '../src/core/brush.ts';
import { discLoop, penOutline } from '../src/core/outline.ts';
import { StrokeBuilder } from '../src/core/stroke-builder.ts';

const pen: PenSettings = {width: 4, color: '#315ca8', pressure: .7, curve: .7, smoothing: .3, taper: 0, speed: .61};
const identity = (x: number, y: number) => ({x, y});

test('лёгкое и сильное касания используют обычную кривую нажима', () => {
  for (const width of [1, 4, 100]) for (const p of [.09, .5, 1]) {
    const b = new StrokeBuilder({...pen, width}, identity, 1, 50, 25);
    b.add(50, 25, p, 0);
    const live = b.previewPoints();
    assert.deepEqual(live, Float32Array.of(0, 0, penWidth(penRange({...pen, width}), pen.curve, p)));
    b.releaseAt(50, 25);
    assert.deepEqual(b.finish(), live);
  }
});

test('один отсчёт сильного или слабого нажима достигает границы при любой жёсткости D', () => {
  for (const curve of [-PEN_CURVE_LIMIT, -1, 0, .82, 1, PEN_CURVE_LIMIT]) {
    const settings = {...pen, curve, speed: 0};
    setPenRange(settings, 1.54, 6.6);
    const b = new StrokeBuilder(settings, identity, 1, 0, 0);
    b.add(0, 0, .5, 0);
    b.add(20, 0, Math.fround(.9), 16);
    assert.equal(b.tipWidth, 6.6);
    b.add(40, 0, Math.fround(.1), 32);
    assert.equal(b.tipWidth, 1.54);
    const live = b.previewPoints();
    assert.equal(live.at(-4), Math.fround(6.6));
    assert.equal(live.at(-1), Math.fround(1.54));
    b.releaseAt(40, 0);
    assert.deepEqual(b.finish(), live);
  }
});

test('мелкие колебания нажима сглажены и у краёв, быстрый выход на границу не даёт скачка', () => {
  for (const p of [.12, .5, .88]) {
    for (const delta of [-.01, .01]) {
      assert.ok(Math.abs(smoothPenPressure(p, p+delta) - (p+delta/2)) < 1e-12);
    }
  }
  for (const previous of [.1, .2, .5, .8, .9]) {
    let last = smoothPenPressure(previous, .1);
    for (let i = 11; i <= 90; i++) {
      const current = smoothPenPressure(previous, i/100);
      assert.ok(current > last && current - last <= .015 + 1e-12);
      last = current;
    }
  }
});

test('сглаживание не создаёт скачка у границ нажима D', () => {
  for (const curve of [-PEN_CURVE_LIMIT, PEN_CURVE_LIMIT]) {
    const settings = {...pen, curve, speed: 0};
    setPenRange(settings, 1.54, 6.6);
    for (const [pressure, width] of [[.1001, 1.54], [.8999, 6.6]]) {
      const b = new StrokeBuilder(settings, identity, 1, 0, 0);
      b.add(0, 0, .5, 0);
      b.add(20, 0, pressure, 16);
      assert.ok(Math.abs(b.tipWidth - width) < .02);
    }
  }
});

test('первое движение любой длины сразу продолжает касание при любом масштабе', () => {
  for (const scale of [.25, 1, 4]) for (const dx of [.01, .4, 1.8, 3.8]) {
    const b = new StrokeBuilder(pen, (x, y) => ({x: y/scale, y: -x/scale}), scale, 0, 0);
    b.add(0, 0, .09, 0);
    b.add(dx, 0, .09, 16);
    const live = b.previewPoints();
    assert.ok(live.length >= 6);
    assert.equal(live.at(-2), Math.fround(-dx / scale));
    assert.deepEqual(b.finish(), live);
  }
});

test('маленький оборот в обе стороны и его продолжение рисуются с нажимом', () => {
  for (const direction of [-1, 1]) {
    const settings = {...pen, smoothing: 0, speed: 0};
    const b = new StrokeBuilder(settings, identity, 1, 0, 0);
    for (let i = 0; i <= 32; i++) {
      const a = direction * i * Math.PI / 16;
      b.add(Math.cos(a) - 1, Math.sin(a), .09, i * 8);
    }
    const circle = b.previewPoints();
    assert.ok(circle.length > 9);
    assert.ok(circle.some((v, i) => i%3 === 1 && v > .9));
    assert.ok(circle.some((v, i) => i%3 === 1 && v < -.9));
    b.add(20, 0, .09, 280);
    const line = b.finish()!;
    assert.equal(line.at(-3), 20);
    assert.ok(line.every((v, i) => i%3 !== 2 || v === Math.fround(penWidth(penRange(pen), pen.curve, .09))));
  }
});

test('снятие нажима на месте сохраняет уже нанесённую толщину', () => {
  const b = new StrokeBuilder({...pen, width: 90, pressure: 1, smoothing: 0}, identity, 1, 0, 0);
  b.add(0, 0, .09, 0);
  for (let i = 1; i <= 12; i++) b.add(i, 0, .95, i*16);
  const thick = b.previewPoints();
  for (let i = 1; i <= 12; i++) b.add(12, 0, .09, 200 + i*16);
  b.releaseAt(12, 0);
  assert.deepEqual(penOutline(b.finish()!), penOutline(thick));
});

test('остановка с сильным нажимом сохраняет тонкий подход и отход', () => {
  const b = new StrokeBuilder({...pen, width: 25, pressure: 1, speed: 0, smoothing: 0}, identity, 1, 0, 0);
  b.add(0, 0, .1, 0);
  b.add(100, 0, .1, 16);
  for (let i = 1; i <= 24; i++) b.add(100, 0, i < 10 ? 1 : .1, 16 + 8*i);
  b.add(200, 0, .1, 220);
  const pts = b.finish()!;
  const stop = [];
  for (let i = 0; i < pts.length; i += 3) if (pts[i] === 100) stop.push(pts[i+2]);
  assert.ok(stop[0] <= 5.01 && Math.max(...stop) > 49 && stop.at(-1)! < 5.01);
});

test('сужение видно до отрыва, прогноз не меняет записанный конец', () => {
  const b = new StrokeBuilder({...pen, width: 20, taper: .2, smoothing: 0, pressure: .8, curve: 0, speed: 0}, identity, 1, 0, 0);
  for (let i = 0; i <= 120; i++) b.add(i, 0, .5, 8*i);
  const pts = b.previewPoints();
  assert.equal(pts[2], 8);
  assert.equal(pts.at(-1), 8);
  assert.equal(Math.max(...pts.filter((_, i) => i%3 === 2)), 20);
  const forecast = b.previewPoints([132, 0, 20]);
  assert.deepEqual(forecast.slice(0, -3), pts);
  assert.deepEqual(forecast.slice(-3), Float32Array.of(132, 0, 8));
  b.releaseAt(120, 0);
  assert.deepEqual(b.finish(), pts);
});

test('скорость, сужение, прогноз и отрыв сохраняют границы, включая фиксированную толщину', () => {
  for (const max of [3, 3.5, 14]) {
    const settings = {...pen, speed: 1, taper: 1, smoothing: 0};
    setPenRange(settings, 3, max);
    const b = new StrokeBuilder(settings, identity, 1, 0, 0);
    for (let i = 0; i < 10; i++) b.add(i*100, 0, i < 5 ? .01 : 1, i*4);
    const preview = b.previewPoints([910, 0, b.tipWidth]);
    b.releaseAt(905, 0);
    for (const pts of [preview, b.finish()!]) {
      assert.ok(pts.every((v,i) => i%3 !== 2 || (v >= 3 && v <= max)));
    }
  }
});

test('отрыв в новой позиции продлевает видимый след с последней контактной толщиной', () => {
  const b = new StrokeBuilder({...pen, width: 100}, identity, 1, 0, 0);
  b.add(0, 0, .1, 0);
  b.add(15, 2, .8, 16);
  const contact = b.previewPoints();
  b.releaseAt(18, 12);
  const pts = b.finish()!;
  assert.deepEqual(pts.slice(-6, -3), contact.slice(-3));
  assert.deepEqual(pts.slice(-3), Float32Array.of(18, 12, contact.at(-1)!));
});

test('при ослаблении нажима ширина убывает до кончика без ступеньки на отставании фильтра', () => {
  const settings = {...pen, curve: .6, smoothing: .39, speed: 0};
  setPenRange(settings, .8, 7.85);
  for (const scale of [.5, 1, 4]) {
    const b = new StrokeBuilder(settings, (x, y) => ({x: y/scale, y: -x/scale}), scale, 0, 0);
    const samples = [[0,0,.7], [5,-.4,.74], [10,-.7,.76], [13,-.7,.7], [14.5,-.72,.62], [17,-.65,.32]];
    samples.forEach(([x,y,p], i) => b.add(x, y, p, 16*i));
    const live = b.previewPoints();
    assert.deepEqual(live.slice(-3), Float32Array.of(-.65/scale, -17/scale, b.tipWidth));
    assert.ok(live.at(-4)! > live.at(-1)!, 'последний нажим не должен повторяться на прямом участке');
    assert.deepEqual(b.previewPoints([0, -20/scale, b.tipWidth]).slice(0,-3), live);
    assert.deepEqual(b.finish(), live);
    b.releaseAt(17, -.65);
    assert.deepEqual(b.finish(), live);
  }
});

test('при спаде нажима сохраняются поворот при отрыве и настоящий тонкий отрезок', () => {
  const settings = {...pen, smoothing: .39, speed: 0, curve: 0};
  const b = new StrokeBuilder(settings, identity, 1, 0, 0);
  b.add(0, 0, .8, 0);
  b.add(8, 0, .8, 16);
  b.add(16, 0, .2, 32);
  const live = b.previewPoints();
  assert.ok(live.at(-4)! > live.at(-1)!);
  b.releaseAt(16, 6);
  assert.deepEqual(b.finish(), Float32Array.of(...live, 16, 6, b.tipWidth));

  const thin = new StrokeBuilder(settings, identity, 1, 0, 0);
  thin.add(0, 0, .6, 0);
  thin.add(8, 0, .4, 16);
  thin.add(16, 0, .5, 32); // Сглаженный нажим держится на 0,5.
  thin.releaseAt(16, 0);
  const pts = thin.finish()!;
  assert.equal(pts.at(-4), pts.at(-1));
  assert.ok(pts.at(-3)! - pts.at(-6)! > 6);
});

test('короткий след внутри широкого отпечатка даёт один круг без выступов', () => {
  const pts = Float32Array.of(0, 0, 10, 2, 0, 32, 4, 0, 80, 5, 0, 50, 7, 0, 20);
  assert.deepEqual(penOutline(pts), [discLoop(4, 0, 40)]);
});

// Экстремум проекции квадратичного сплайна Canvas/SVG на выбранное направление.
function support(loop: Float32Array, nx: number, ny: number): number {
  const project = (i: number) => nx*loop[i] + ny*loop[i+1];
  let far = -Infinity;
  for (let i = 0; i < loop.length; i += 2) {
    const c = project(i);
    const a = (project((i + loop.length - 2) % loop.length) + c)/2;
    const b = (project((i + 2) % loop.length) + c)/2;
    far = Math.max(far, a, b);
    const t = (a - c)/(a - 2*c + b);
    if (t > 0 && t < 1) far = Math.max(far, (1-t)**2*a + 2*t*(1-t)*c + t*t*b);
  }
  return far;
}

test('боковые стороны широкого следа касаются отпечатков при редком и частом вводе', () => {
  for (const pts of [
    [0,0,10, 65,12,100], [0,0,100, 65,12,10], [0,0,80, 65,12,80],
    [0,0,2, 500,0,50, 1000,0,2], [0,0,15, 2,0,60, 12,0,45, 50,0,70],
  ]) {
    const loops = penOutline(Float32Array.from(pts));
    for (let k = 0; k < 120; k++) {
      const a = k*Math.PI/60, nx = Math.cos(a), ny = Math.sin(a);
      const actual = Math.max(...loops.map(loop => support(loop, nx, ny)));
      let expected = -Infinity;
      for (let i = 0; i < pts.length; i += 3) expected = Math.max(expected, pts[i]*nx + pts[i+1]*ny + pts[i+2]/2);
      assert.ok(Math.abs(actual-expected) < .25, `угол ${k*3}°, край ${actual}, ожидается ${expected}`);
    }
  }
});
