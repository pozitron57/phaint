// Характер пера при одинаковом нажиме, редком вводе и смене направления в петле.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strokeIntersectsSweep } from '../src/core/hit.ts';
import { makeStroke } from '../src/core/types.ts';
import { PEN_CURVE_LIMIT, penRange, penWidth, setPenRange, setThinRatio, thinRatio, stepPenRange } from '../src/core/brush.ts';
import { defaultSettings, mergeSettings } from '../src/core/settings.ts';
import { StrokeBuilder } from '../src/core/stroke-builder.ts';

const pen = {...defaultSettings().fountain, width: 4, pressure: .9};
const identity = (x: number, y: number) => ({x, y});

test('острое перо сохраняет близкую ширину ножек и равномерные связки при сильном нажиме', () => {
  const nib = defaultSettings().fountain;
  const measure = (degrees:number, scale:number) => {
    const a = (90 + nib.slant + degrees)*Math.PI/180;
    const b = new StrokeBuilder(nib, (x,y)=>({x:y/scale,y:-x/scale}), scale, 0, 0);
    b.add(0,0,1,0);
    b.add(80*scale*Math.cos(a),80*scale*Math.sin(a),1,100);
    const angle = a - Math.PI/2 - b.brush.nibAngle!;
    return b.finish()!.at(-1)! * Math.hypot(Math.sin(angle), b.brush.nibAspect!*Math.cos(angle));
  };
  for (const scale of [1,4]) {
    const broad = penRange(nib).max, thin = broad*thinRatio(nib);
    assert.ok(Math.abs(measure(0,scale)-broad)<1e-5);
    for (const angle of [-15,15]) assert.ok(measure(angle,scale)>.99*broad);
    for (const angle of [-110,70,90,135,180]) assert.ok(Math.abs(measure(angle,scale)-thin)<1e-5);
  }
  setThinRatio(nib,1);
  for (const angle of [0,45,90,180]) assert.ok(Math.abs(measure(angle,1)-penRange(nib).max)<1e-5);
});

test('перо сужает след на выходе из ножки, не переписывая её при отрыве', () => {
  const nib = {...defaultSettings().fountain, slant:0, smoothing:0};
  for (const step of [.25,6]) {
    const b = new StrokeBuilder(nib,identity,1,0,0);
    b.add(0,0,1,0);
    b.add(0,40,1,50);
    const stem = b.previewPoints();
    for (let x=step;x<=6;x+=step) b.add(x,40,1,50+x);
    const exit = b.previewPoints();
    const angle = b.brush.nibAngle!;
    const width = exit.at(-1)! * Math.hypot(Math.sin(angle), b.brush.nibAspect!*Math.cos(angle));
    const thin = penRange(nib).max*thinRatio(nib);
    assert.ok(width >= thin && width < thin*1.1);
    assert.deepEqual(exit.slice(0,stem.length),stem);
    b.releaseAt(6,40);
    assert.deepEqual(b.finish(),exit);
  }
});

test('широкий ход F достигает обеих границ за один отсчёт при любой жёсткости', () => {
  const nib = {...defaultSettings().fountain, slant:0};
  setPenRange(nib, 1.54, 6.6);
  const range = penRange(nib);
  for (let i = -PEN_CURVE_LIMIT*50; i <= PEN_CURVE_LIMIT*50; i++) {
    nib.curve = i/50;
    const b = new StrokeBuilder(nib, identity, 1, 0, 0);
    // На установившемся ходе вниз меряем толщину поперёк движения.
    const a = b.brush.nibAngle!;
    const projection = Math.hypot(Math.cos(a), b.brush.nibAspect!*Math.sin(a));
    const width = () => b.previewPoints().at(-1)! * projection;
    b.add(0, 0, .5, 0);
    b.add(0, 100, .5, 16);
    assert.ok(Math.abs(width() - penWidth(range, nib.curve, .5)) < 1e-5);
    b.add(0, 120, Math.fround(.9), 32);
    assert.ok(Math.abs(width() - range.max) < 1e-5);
    b.add(0, 140, Math.fround(.1), 48);
    assert.ok(Math.abs(width() - range.min) < 1e-5);
    const live = b.previewPoints();
    b.releaseAt(0, 140);
    assert.deepEqual(b.finish(), live);
  }
});

test('сглаживание пера ослабляет дрожь в экранных пикселях при разных масштабах', () => {
  const settings = defaultSettings();
  for (const scale of [1, 5]) {
    const deviation = (smoothing: number): number => {
      const nib = {...settings.fountain, smoothing, contrast:0, pressure:0};
      const b = new StrokeBuilder(nib, (x, y) => ({x:x/scale, y:y/scale}), scale, 0, 0);
      b.add(0, 0, .5, 0);
      let sum = 0;
      for (let i = 1; i <= 40; i++) {
        b.add(i*2, i%2 ? 1 : -1, .5, i*8);
        if (i > 20) sum += Math.abs(b.previewPoints().at(-2)! * scale);
      }
      const live = b.previewPoints();
      b.releaseAt(80, -1);
      assert.deepEqual(b.finish(), live);
      return sum/20;
    };
    const raw = deviation(0), normal = deviation(settings.fountain.smoothing), strong = deviation(1);
    assert.ok(Math.abs(raw - 1) < 1e-6 && normal < .85*raw && strong < .5*normal);
  }
  const old = mergeSettings({version:17, pen:{smoothing:.92}});
  assert.equal(old.fountain.smoothing, settings.fountain.smoothing);
  assert.equal(mergeSettings({version:14, pen:{smoothing:0}}).fountain.smoothing, settings.fountain.smoothing);
  for (const value of [-1, 0, .8, 1, 2]) {
    const restored = mergeSettings({...old, fountain:{...old.fountain, smoothing:value}});
    assert.equal(restored.fountain.smoothing, Math.max(0, Math.min(1, value)));
    assert.equal(restored.pen.smoothing, .92);
  }
});

test('перенос профиля пера сохраняет раскрытие, пропорцию и жёсткость', () => {
  const old = {width: 3.8, pressure: .61, contrast: .79, slant: 15};
  const s = mergeSettings({version: 16, fountain: old});
  const nib = s.fountain;
  assert.equal(s.version, 18);
  assert.deepEqual(penRange(nib), {min: 2.418624, max: 9.984576});
  assert.ok(Math.abs(thinRatio(nib) - .289/1.632) < 1e-9);
  assert.ok(nib.curve > 0 && nib.curve < PEN_CURVE_LIMIT);
  for (const [p, response] of [[.1, 0], [.5, .5**1.2], [.9, 1]]) {
    const expected = old.width * (1 + old.pressure*(2*response - 1));
    const b = new StrokeBuilder(nib, identity, 1, 0, 0);
    b.add(0, 0, p, 1);
    assert.ok(Math.abs(b.tipWidth - expected) < 1e-8);
  }
  assert.deepEqual(mergeSettings(s), s);
  const high = mergeSettings({version: 16, fountain:{width:60, pressure:1, contrast:1}});
  assert.deepEqual(penRange(high.fountain), {min:12.96, max:216});
  assert.deepEqual(mergeSettings(high), high);
  for (const [min,max] of [[2,8],[6,6],[.05,216],[170,205]]) {
    setPenRange(nib, min, max);
    for (const ratio of [.06, .2, .75, 1]) {
      setThinRatio(nib, ratio);
      assert.deepEqual(penRange(nib), {min,max});
      assert.ok(Math.abs(thinRatio(nib) - ratio) < 1e-9);
      assert.deepEqual(mergeSettings(s), s);
    }
  }
  setPenRange(nib, 2, 8);
  setThinRatio(nib, .25);
  stepPenRange(nib, 1);
  assert.deepEqual(penRange(nib), {min:2.2,max:8.8});
  assert.ok(Math.abs(thinRatio(nib)-.25) < 1e-9);
});

test('поперёк движения толщина равна заданной доле широкого штриха при любом нажиме и наклоне', () => {
  const nib = defaultSettings().fountain;
  setPenRange(nib, 2, 10);
  const measure = (a: number, pressure: number) => {
    const b = new StrokeBuilder(nib, identity, 1, 0, 0);
    const dx = Math.cos(a), dy = Math.sin(a);
    for (let d=0; d<=180; d+=2) b.add(dx*d, dy*d, pressure, d*3);
    const pts = b.finish()!;
    // Проекция последнего эллиптического отпечатка на нормаль к штриху.
    const angle = a - b.brush.nibAngle!;
    return pts.at(-1)! * Math.hypot(Math.sin(angle), b.brush.nibAspect! * Math.cos(angle));
  };
  for (const slant of [-45, 0, 15, 45]) {
    nib.slant = slant;
    const axis = slant*Math.PI/180 + Math.PI/2;
    for (const ratio of [.06, .25, 1]) {
      setThinRatio(nib, ratio);
      for (const curve of [-PEN_CURVE_LIMIT,0,PEN_CURVE_LIMIT]) {
        nib.curve = curve;
        for (const p of [0,.1,.3,.5,.7,.9,1]) {
          const wide = penWidth({min:2,max:10}, curve, p);
          assert.ok(Math.abs(measure(axis, p) - wide) < 1e-4);
          assert.ok(Math.abs(measure(axis - Math.PI/2, p) - wide*ratio) < 1e-4);
        }
      }
    }
  }
});

test('тонкий контур сохраняет 20 % даже на нижней границе широкого штриха', () => {
  const nib = {...defaultSettings().fountain, slant:0};
  setPenRange(nib, .05, 5);
  setThinRatio(nib, .2);
  const b = new StrokeBuilder(nib, identity, 1, 0, 0);
  for (let x=0; x<=40; x++) b.add(x, 0, 0, 5*x);
  const stroke = {...makeStroke(1, 1, 0, 0, b.finish()!, '#000'), ...b.brush};
  for (const sign of [-1,1]) {
    const inside = {x:30,y:sign*.0049}, outside = {x:30,y:sign*.0051};
    assert.ok(strokeIntersectsSweep(stroke, inside, inside, 0));
    assert.ok(!strokeIntersectsSweep(stroke, outside, outside, 0));
  }
});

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
    const b = new StrokeBuilder({...pen, slant:12, contrast:.8}, identity, 1, 0, 0);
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
