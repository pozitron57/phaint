// Видимая нижняя кромка в месте выхода волосной линии из широкого штриха.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setThinRatio } from '../src/core/brush.ts';
import { strokeIntersectsSweep } from '../src/core/hit.ts';
import { defaultSettings } from '../src/core/settings.ts';
import { StrokeBuilder } from '../src/core/stroke-builder.ts';
import { makeStroke } from '../src/core/types.ts';

const width = 10;

test('тонкая связка переходит в ножку одинаково при близких углах входа и разной частоте отсчётов', () => {
  const nib = {...defaultSettings().fountain, width, slant:0, pressure:0, smoothing:0};
  function profile(degrees: number, step: number): number[] {
    const angle = degrees*Math.PI/180, startX = -10*width*Math.cos(angle), startY = -10*width*Math.sin(angle);
    const b = new StrokeBuilder(nib, (x, y) => ({x, y}), 1, startX, startY);
    b.add(startX, startY, .5, 0);
    b.add(0, 0, .5, 200);
    const widths = [b.previewPoints().at(-1)!];
    let y = 0;
    for (const end of [.25, 1, 2, 4, 8]) {
      do {
        y = Math.min(end*width, y + step);
        b.add(0, y, .5, 200 + y*2);
      } while (y < end*width);
      widths.push(b.previewPoints().at(-1)!);
    }
    return widths;
  }
  const reference = profile(-9, .5);
  const travel = reference.at(-1)! - reference[0];
  const opened = reference.map(w => (w - reference[0])/travel);
  assert.ok(opened[1] < .12 && opened[2] > .25 && opened[2] < .7 && opened[4] > .9);
  for (const angle of [-9, -13]) for (const step of [.5, 12]) {
    const widths = profile(angle, step);
    assert.ok(widths.every((w, i) => Math.abs(w - reference[i]) < .02*width));
    assert.ok(widths.slice(1).every((w, i) => w > widths[i]));
  }
});

for (const ratio of [.18, .20]) test(`перепады нажима сохраняют ось прямого хода и связки при доле ${ratio * 100} %`, () => {
  // При повёрнутом на 90° виде экранный ход вниз идёт по мировой X, вправо — по −Y.
  const toWorld = (x: number, y: number) => ({x: y, y: -x});
  // При наклоне 12° площадка пера горизонтальна, поэтому центры лежат на оси хода.
  const pen = {...defaultSettings().fountain, width, pressure: 1, slant: 12};
  setThinRatio(pen, ratio);
  const b = new StrokeBuilder(pen, toWorld, 1, 0, 0);
  const foot = 12 * width;
  for (let i = 0; i <= 12; i++) {
    b.add(0, i * width, i % 4 === 0 ? .2 : .8, i * 8);
    const ink = {...makeStroke(1, 1, 0, 0, b.previewPoints(), '#000'), ...b.brush};
    const tip = toWorld(0, i * width);
    assert.ok(strokeIntersectsSweep(ink, tip, tip, 0), 'Острый конец пера должен касаться бумаги');
  }
  const down = b.previewPoints();
  for (let i = 1; i < down.length; i += 3) assert.ok(Math.abs(down[i]) < 1e-5);

  // В единственном длинном событии проверяем и середину, и конец связки.
  b.add(60 * width, foot, .8, 120);
  const pts = b.finish()!;
  const middle = 30 * width;
  let midY: number | undefined;
  for (let i = 3; i < pts.length; i += 3) {
    const x0 = -pts[i - 2], x1 = -pts[i + 1];
    if (x0 <= middle && middle < x1) {
      midY = pts[i - 3] + (pts[i] - pts[i - 3]) * (middle - x0) / (x1 - x0);
      break;
    }
  }
  assert.ok(midY !== undefined && Math.abs(midY - foot) <= .1, 'Посредине длинного шага связка должна идти по оси руки');
  // При 18 % смещения плеча нет. При 20 % у раскрытого пера центр отпечатка
  // на связке сдвинут к держателю меньше чем на сотую пикселя.
  assert.equal(pts.at(-2), -60 * width);
  const offset = foot - pts.at(-3)!;
  assert.ok(offset >= 0 && offset <= (ratio === .18 ? 0 : .01));
});

for (const [label, angle, radius, downPressure, exitPressure] of [
  ['острый разворот вверх-вправо', 20, 0, .62, .62],
  ['острый разворот со сбросом нажима', 20, 0, .8, .4],
  ['скруглённый поворот к горизонтали', 0, 1.6, .62, .62],
] as const) {
  test(`перьевая ручка: из нижнего края выходит тонкая связка — ${label}`, () => {
    const pen = {...defaultSettings().fountain, width, pressure: .53};
    const b = new StrokeBuilder(pen, (x, y) => ({x, y}), 1, 0, 0);
    let time = 0;
    const add = (x: number, y: number, pressure: number) => b.add(x, y, pressure, time += 8);
    const foot = 6 * width;
    for (let i = 0; i <= 20; i++) add(0, foot * i / 20, downPressure);
    const a = angle * Math.PI / 180;
    const turn = Math.PI / 2 + a;
    const arcSteps = Math.ceil(radius * turn / 1.6);
    for (let i = 1; i <= arcSteps; i++) {
      const t = turn * i / arcSteps;
      add(radius * (1 - Math.cos(t)), foot + radius * Math.sin(t), downPressure);
    }

    // Оси отсчитываются от начала прямой связки. X идёт вдоль неё, Y — к наружному краю.
    const x0 = radius * (1 - Math.cos(turn)), y0 = foot + radius * Math.sin(turn);
    const tx = Math.cos(a), ty = -Math.sin(a);
    const point = (x: number, y: number) => ({x: x0 + x * tx - y * ty, y: y0 + x * ty + y * tx});
    for (let i = 1; i <= 38; i++) {
      const p = point(i * 1.6, 0);
      add(p.x, p.y, exitPressure);
      if (i === 1) {
        const contact = b.previewPoints(), ahead = point(4, 0);
        const ink = {...makeStroke(1, 1, 0, 0, contact, '#000'), ...b.brush};
        assert.ok(strokeIntersectsSweep(ink, p, p, 0));
        const predicted = b.previewPoints([ahead.x, ahead.y, b.tipWidth]);
        assert.deepEqual(predicted, contact);
        assert.deepEqual(b.previewPoints(), contact);
      }
    }
    const stroke = {...makeStroke(1, 1, 0, 0, b.finish()!, '#000000'), ...b.brush};
    // Тем же касанием контура, что у ластика, находим обе стороны чернил поперёк линии.
    function edge(distance: number, sign: 1 | -1 = 1): number {
      let near = -2 * width, far = 2 * width;
      const outside = point(distance, sign * far);
      assert.ok(strokeIntersectsSweep(stroke, point(distance, sign * near), outside, 0));
      for (let i = 0; i < 16; i++) {
        const mid = (near + far) / 2;
        if (strokeIntersectsSweep(stroke, point(distance, sign * mid), outside, 0)) near = mid;
        else far = mid;
      }
      return near;
    }
    const hairline = edge(3 * width) + edge(3 * width, -1);
    assert.ok(hairline < width / 2, 'После разворота должен оставаться тонкий соединительный штрих');
    // У выхода из широкой части допускается подъём края на одну толщину тонкой линии.
    const rise = edge(0) - edge(.8 * width);
    assert.ok(rise <= hairline, `Выступ ${rise.toFixed(2)} превышает толщину связки ${hairline.toFixed(2)}`);
  });
}
