import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PEN_CURVE_LIMIT } from '../src/core/brush.ts';
import { strokeIntersectsSweep } from '../src/core/hit.ts';
import { defaultSettings } from '../src/core/settings.ts';
import { StrokeBuilder } from '../src/core/stroke-builder.ts';
import { transformObject } from '../src/core/transform.ts';
import { makeStroke, type StrokeObj } from '../src/core/types.ts';

// Левая граница чернил на горизонтальном сечении, включая скругление контура.
function leftEdge(stroke: StrokeObj, y: number): number {
  const outside = {x: -30, y};
  let lo = outside.x, hi = 0;
  assert.ok(strokeIntersectsSweep(stroke, outside, {x: hi, y}, 0));
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    if (strokeIntersectsSweep(stroke, outside, {x: mid, y}, 0)) hi = mid;
    else lo = mid;
  }
  return hi;
}

test('основание двойки сохраняет уже нарисованный край диагонали во время выхода вправо', () => {
  const scale = 7;
  for (const contrast of [.6, .8, 1]) {
    const pen = {...defaultSettings().fountain, width: 3.15, pressure: .53, contrast};
    const b = new StrokeBuilder(pen, (x, y) => ({x: x / scale, y: y / scale}), scale, 0, 0);
    let x = 0, y = 0, t = 0;
    b.add(0, 0, .75, t);
    function move(toX: number, toY: number, steps: number, pressure = .75): void {
      for (let i = 1; i <= steps; i++) {
        b.add(scale * (x + (toX - x) * i / steps), scale * (y + (toY - y) * i / steps), pressure, t += 8);
      }
      x = toX;
      y = toY;
    }
    const snapshot = (): StrokeObj => ({...makeStroke(1, 1, 0, 0, b.previewPoints(), '#000'), ...b.brush});
    move(3, 4, 8);
    move(-16, 23, 41);
    const atTurn = snapshot();
    // Угол цифры, начало горизонтального штриха и длинное продолжение.
    move(-15.9, 23.2, 1);
    move(-15.7, 23.3, 1);
    move(-13.8, 23.6, 3);
    move(-13.2, 23.525, 1, .45);
    const leavingTurn = snapshot();
    move(-9, 23, 7, .45);
    move(2, 22, 18, .45);
    const finished = snapshot();

    // В этих сечениях диагональ уже проведена. Её будущая горизонталь лежит ниже.
    for (const section of [19, 20]) {
      const finalEdge = leftEdge(finished, section);
      for (const previous of [atTurn, leavingTurn]) {
        // Один пиксель по нормали к наклонному краю даёт около полутора по X.
        const change = Math.abs(leftEdge(previous, section) - finalEdge) * scale;
        assert.ok(change < 1.7, `На высоте ${section} край сместился на ${change.toFixed(2)} px`);
      }
    }
  }
});

test('направление отпечатка следует за поворотом холста, затем за отражением и поворотом штриха', () => {
  const pen = {...defaultSettings().fountain, slant: 31};
  const normal = new StrokeBuilder(pen, (x, y) => ({x, y}), 1, 0, 0);
  const rotated = new StrokeBuilder(pen, (x, y) => ({x: y/4, y: -x/4}), 4, 0, 0);
  assert.ok(normal.brush.nibAngle !== undefined && rotated.brush.nibAngle !== undefined);
  const parallel = (a: number, b: number) => Math.abs(Math.sin(a - b)) < 1e-8;
  assert.ok(parallel(rotated.brush.nibAngle, normal.brush.nibAngle - Math.PI/2));
  const stroke: StrokeObj = {...makeStroke(1, 1, 0, 0, Float32Array.of(0,0,5, 0,10,5), '#315ca8'),
    ...normal.brush};
  for (const [m, expected] of [
    [{a: 0, b: 1, c: -1, d: 0, e: 0, f: 0}, normal.brush.nibAngle + Math.PI/2],
    [{a: -1, b: 0, c: 0, d: 1, e: 0, f: 0}, Math.PI - normal.brush.nibAngle],
  ] as const) {
    const changed = transformObject(stroke, m, true);
    assert.ok(changed.kind === 'stroke' && changed.nibAngle !== undefined && parallel(changed.nibAngle, expected));
  }
});

test('все полученные отпечатки пера точно сохраняются при продлении и отрыве', () => {
  const width = 4;
  const pen = {...defaultSettings().fountain, width};
  const b = new StrokeBuilder(pen, (x, y) => ({x, y}), 1, 0, 0);
  for (let y = 0; y <= 80; y++) b.add(0, y, .65, 8*y);
  const contact = b.previewPoints();
  for (let y = 81; y <= 120; y++) b.add(0, y, .65, 8*y);
  b.releaseAt(0, 120);
  const settled = b.finish()!;
  assert.deepEqual(settled.slice(0, contact.length), contact);
});

test('перо сокращает только промежуточные отпечатки одного события при любой жёсткости', () => {
  const settings = defaultSettings();
  for (const curve of [-PEN_CURVE_LIMIT, 0, PEN_CURVE_LIMIT]) {
    const draw = (scale: number) => {
      const pen = {...settings.fountain, curve, slant:0, smoothing:0};
      const b = new StrokeBuilder(pen, (x, y) => ({x:x/scale, y:y/scale}), scale, 0, 0);
      b.add(0, 0, .4, 0);
      b.add(0, 100*scale, .9, 16);
      const down = b.previewPoints();
      let seen = down, time = 16;
      // Пауза с изменением нажима, продолжение той же прямой и поворот.
      for (const [x, y, p] of [[0,100,.2], [0,140,.8], [50,150,.7], [100,130,.4]]) {
        b.add(x*scale, y*scale, p, time += 16);
        const next = b.previewPoints();
        assert.ok(next.length > seen.length);
        assert.deepEqual(next.subarray(0, seen.length), seen);
        seen = next;
      }
      b.releaseAt(115*scale, 90*scale);
      const done = b.finish()!;
      assert.ok(done.length > seen.length);
      assert.deepEqual(done.subarray(0, seen.length), seen);
      assert.deepEqual(done, b.previewPoints());
      return down;
    };
    const normal = draw(1), zoom = draw(8);
    // У длинного прямого шага между контактами перо рассчитывает 16 отпечатков.
    // Оставляем изгиб раскрытия, при увеличении сохраняем больше деталей.
    assert.ok(normal.length > 6 && normal.length < 18*3);
    assert.deepEqual(draw(.5), normal);
    assert.ok(zoom.length > normal.length);
    assert.deepEqual(zoom.subarray(-3), normal.subarray(-3));
  }
});
