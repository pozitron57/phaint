// Один штрих вдоль каждого края и обратно. Сравниваем все точки и нажим с тем же непрерывным жестом.
const { app, test } = window.__phaint;
const live = document.getElementById('live');
const assert = (ok, message) => { if (!ok) throw new Error(message); };
const right = live.clientWidth - 1, bottom = live.clientHeight - 1;
const cases = [
  ['pen', 'pen', [[140,180], [0,180], [0,240], [140,240]], [0,20]],
  ['fountain', 'pen', [[320,140], [320,0], [400,0], [400,140]], [20,0]],
  ['pen', 'mouse', [[right-140,300], [right,300], [right+12,360], [right-140,360]], [right,20]],
  ['marker', 'pen', [[520,bottom-140], [520,bottom], [600,bottom], [600,bottom-140]], [20,bottom]],
];
app.settings.grid.enabled = false;
app.settings.input.predict = false;
app.toolbar.el.hidden = true;
const between = (from, to, k) => from.map((v,i) => v + (to[i] - v) * k);

for (const [tool, kind, [start, edge, along, back], stray] of cases) {
  app.selectTool(tool, false);
  const count = app.doc.size;
  const event = (type, [x,y], pressure, buttons, t) => {
    const e = new PointerEvent(type, {pointerId:5, pointerType:kind, isPrimary:true, clientX:x, clientY:y,
      pressure, buttons, button:type === 'pointermove' ? -1 : 0, bubbles:true, cancelable:true});
    Object.defineProperty(e, 'timeStamp', {value:t});
    return e;
  };
  const draw = async interrupted => {
    live.dispatchEvent(event('pointerdown', start, .3, 1, 100));
    live.dispatchEvent(event('pointermove', between(start, edge, .98), .5, 1, 118));
    live.dispatchEvent(event('pointermove', edge, 0, 1, 120));
    if (interrupted) {
      live.dispatchEvent(event('lostpointercapture', [0,0], 0, 0, 122));
      assert(app.input.drawing && app.doc.size === count, 'Потеря захвата преждевременно завершила штрих ' + tool);
      document.body.dispatchEvent(event('pointermove', stray, 0, 0, 125));
    }
    // После потери захвата события может получить другой элемент окна.
    const target = interrupted ? document.body : live;
    for (let i = 1; i < 6; i++)
      target.dispatchEvent(event('pointermove', between(edge, along, i/6), .7, interrupted ? 0 : 1, 126+i*2));
    const motion = event('pointermove', along, .85, interrupted ? 0 : 1, 140);
    if (interrupted && kind === 'mouse') {
      const hover = event('pointermove', stray, 0, 0, 145);
      Object.defineProperty(hover, 'getCoalescedEvents', {value:() => [motion, event('pointermove', stray, 0, 0, 145)]});
      target.dispatchEvent(hover);
    } else target.dispatchEvent(motion);
    target.dispatchEvent(event('pointermove', between(along, back, .02), .6, 1, 146));
    target.dispatchEvent(event('pointermove', back, .45, 1, 160));
    assert(app.input.drawing && app.doc.size === count, 'Перо прекратило рисовать до отрыва');
    await test.frames(2);
    const dpr = app.view.dpr;
    const tip = live.getContext('2d').getImageData((back[0]-4)*dpr, (back[1]-4)*dpr, 8*dpr, 8*dpr);
    assert(tip.data.some((v,i) => i%4 === 3 && v > 0), 'При возврате от края след должен быть виден до отрыва');
    target.dispatchEvent(event('pointerup', back, 0, 0, 180));
    target.dispatchEvent(event('pointermove', stray, 0, 0, 190));
    assert(!app.input.drawing && app.doc.size === count + 1, 'Один контакт должен дать один штрих');
    return [...app.doc.values()].at(-1);
  };
  const reference = await draw(false);
  test.key('KeyZ');
  const stroke = await draw(true);
  assert(stroke.ox === reference.ox && stroke.oy === reference.oy && stroke.pts.length === reference.pts.length
    && stroke.pts.every((v,i) => v === reference.pts[i]), 'Траектория или нажим у края изменились: ' + tool);
  test.key('KeyZ');
  assert(app.doc.size === count, 'Одна отмена должна убрать весь штрих');
  test.key('KeyY');
}

// Chromium сам выдаёт pointerId и lostpointercapture после явного снятия настоящего захвата.
app.selectTool('pen', false);
const mouse = async (type, x, y, pressed) => {
  await window.phaintNative.testKeys('input', {input:{type, x, y, button:'left', clickCount:1,
    modifiers:pressed ? ['leftbuttondown'] : []}});
  await test.frames(2);
};
let id, lost = false;
live.addEventListener('pointerdown', e => { id = e.pointerId; }, {once:true});
live.addEventListener('lostpointercapture', e => { lost = e.isTrusted; }, {once:true});
await mouse('mouseDown', right-100, 440, true);
await mouse('mouseMove', right, 440, true);
assert(live.hasPointerCapture(id), 'Chromium не захватил указатель при касании');
live.releasePointerCapture(id);
await mouse('mouseMove', right, 490, true);
assert(lost && live.hasPointerCapture(id) && app.input.drawing, 'Холст не вернул реальный захват у края');
await mouse('mouseMove', right-100, 490, true);
await mouse('mouseUp', right-100, 490, false);
const stroke = [...app.doc.values()].at(-1), end = app.view.toWorld(right-100, 490);
assert(!app.input.drawing && app.doc.size === cases.length + 1
  && Math.abs(stroke.ox + stroke.pts.at(-3) - end.x) < .01
  && Math.abs(stroke.oy + stroke.pts.at(-2) - end.y) < .01, 'Не записан возврат от края до подъёма');
await test.idle();
await test.shot('edges');
return {ok:true, strokes:app.doc.size};
