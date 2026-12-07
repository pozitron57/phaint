// Характер пера при одинаковом нажиме, редком вводе и смене направления в петле.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strokeIntersectsSweep } from '../src/core/hit.ts';
import { makeStroke } from '../src/core/types.ts';
import { defaultSettings } from '../src/core/settings.ts';
import { StrokeBuilder } from '../src/core/stroke-builder.ts';

const pen = {...defaultSettings().fountain, width: 4, pressure: 1};
const identity = (x: number, y: number) => ({x, y});

test('нисходящий ход шире обратного и поперечного, также на повёрнутом холсте', () => {
  for (const [scale, toWorld] of [
    [1, identity], [4, (x: number, y: number) => ({x: y/4, y: -x/4})],
  ] as const) {
    const stroke = (x: number, y: number, pressure = .5) => {
      const b = new StrokeBuilder(pen, toWorld, scale, 0, 0);
      b.add(0, 0, pressure, 0);
      b.add(x, y, pressure, 16);
      const pts = b.finish()!;
      const stroke = {...makeStroke(1, 1, 0, 0, pts, '#000'), ...b.brush};
      const mid = toWorld(x/2, y/2), dx = mid.x / Math.hypot(mid.x, mid.y), dy = mid.y / Math.hypot(mid.x, mid.y);
      // Измеряем поперёк чернил на середине длинного установившегося хода.
      let lo = 0, hi = 3*pen.width;
      for (let i = 0; i < 16; i++) {
        const r = (lo + hi)/2, p = {x: mid.x - dy*r, y: mid.y + dx*r};
        if (strokeIntersectsSweep(stroke, p, p, 0)) lo = r;
        else hi = r;
      }
      return {pts, width: 2*lo};
    };
    const down = stroke(0, 200);
    const w = down.width;
    assert.ok(w > 4 * stroke(0, -200).width);
    assert.ok(w > 4 * stroke(200, 0).width);
    assert.ok(stroke(0, 200, .9).width > 2 * stroke(0, 200, .3).width);
    // При двух далёких событиях перо набирает почти всю толщину в начале линии.
    const pts = down.pts;
    assert.ok(pts.some((v, i) => i % 3 === 2 && v > .9*pts.at(-1)! && Math.hypot(pts[i-2], pts[i-1]) < 3*pen.width));
  }
});

test('обратный обход петли меняет местами широкий и тонкий края', () => {
  const radius = 30;
  for (const sign of [-1, 1]) {
    const b = new StrokeBuilder(pen, identity, 1, 0, 0);
    const sides: number[] = [];
    for (let i = 0; i <= 96; i++) {
      const a = i * Math.PI / 48;
      b.add(sign * radius * Math.sin(a), radius * (1 - Math.cos(a)), .5, i*8);
      if (i === 24 || i === 72) {
        const pts = b.previewPoints();
        const x = pts.at(-3)!;
        sides[x < 0 ? 0 : 1] = pts.at(-1)!;
      }
    }
    assert.ok(sides[sign === 1 ? 1 : 0] > 4*sides[sign === 1 ? 0 : 1]);
  }
});

test('точка реагирует на нажим, у остановившегося пера сохраняется раскрытие', () => {
  const b = new StrokeBuilder(pen, identity, 1, 0, 0);
  b.add(0, 0, .1, 0);
  const light = b.previewPoints()[2];
  b.add(0, 0, .9, 8);
  assert.ok(b.previewPoints()[2] > 4*light);
  b.add(-3, 25, .6, 16);
  const before = b.previewPoints().at(-1)! / b.tipWidth;
  b.add(-3, 25, .1, 200);
  assert.ok(Math.abs(b.previewPoints().at(-1)! / b.tipWidth - before) < 1e-6);
});

test('перо рисует по реальному контакту и сохраняет последний видимый след', () => {
  const b = new StrokeBuilder(pen, identity, 1, 0, 0);
  for (let i = 0; i <= 10; i++) b.add(0, i*2, .5, 16*i);
  const contact = b.previewPoints();
  const withPrediction = b.previewPoints([5, 14, b.tipWidth, 10, 8, b.tipWidth]);
  assert.deepEqual(withPrediction, contact);
  assert.deepEqual(b.finish(), contact);
  b.releaseAt(0, 20);
  assert.deepEqual(b.finish(), contact);
});

test('контраст задаёт разницу ходов, наклон поворачивает направление широкого штриха', () => {
  const endpointWidth = (contrast: number, slant: number, x: number, y: number) => {
    const b = new StrokeBuilder({...pen, contrast, slant}, identity, 1, 0, 0);
    b.add(0, 0, .5, 0);
    b.add(x, y, .5, 200);
    return b.finish()!.at(-1)!;
  };
  assert.equal(endpointWidth(0, -35, 100, -100), endpointWidth(0, 35, 0, 100));
  assert.ok(endpointWidth(1, -35, 100, 100) > 2*endpointWidth(1, 35, 100, 100));
});
