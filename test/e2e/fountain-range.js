// Три образца в узком окне и реальные поперечные сечения штрихов на холсте.
const {app, test} = window.__phaint;
const assert = (ok, message) => { if (!ok) throw new Error(message); };
app.view.reset();
app.selectTool('fountain', false);
app.settings.grid.enabled = false;
test.key('KeyB');
const panel = app.panels.brush.el;
const samples = [...panel.querySelectorAll('.nib-sample')];
const section = samples[0].closest('fieldset');
const [low, high] = section.querySelectorAll('.range-values input');
const [ratio, hardness, slant, smoothing] = section.querySelectorAll('label.row > input');
const change = (el, v) => {
  el.value = String(v);
  el.dispatchEvent(new Event('input', {bubbles:true}));
};
const edit = (el, v) => {
  el.focus();
  el.value = String(v);
  el.dispatchEvent(new Event('change', {bubbles:true}));
  el.blur();
};
const images = () => samples.map(c => c.toDataURL());
const shot = async name => {
  await test.idle();
  const {x,y,width,height} = panel.getBoundingClientRect();
  assert(panel.scrollWidth===panel.clientWidth && panel.scrollHeight===panel.clientHeight, 'Панель не помещается в окно');
  await test.shot(name, {x:Math.floor(x)-6,y:Math.floor(y)-6,width:Math.ceil(width)+12,height:Math.ceil(height)+12});
};
assert(samples.length===3 && samples.every((c,i)=>!i || c.getBoundingClientRect().top>=samples[i-1].getBoundingClientRect().bottom),
  'Три надписи друг под другом');
const penSmoothing = app.settings.pen.smoothing, initialSmoothing = app.settings.fountain.smoothing;
change(smoothing, 0);
const rawSamples = images();
change(smoothing, 1);
assert(smoothing.closest('label').textContent.includes('Сглаживание') && images().every((url,i)=>url!==rawSamples[i]) &&
  app.settings.pen.smoothing===penSmoothing, 'Сглаживание пера меняет все три образца и сохраняет настройку ручки');
change(smoothing, initialSmoothing);
edit(low, '2,0'); edit(high, '10');
change(ratio, .2);
assert(Math.abs(app.ink.width-6)<1e-8, 'Курсор и шаг штрихов берут середину широкого диапазона');
const original = images();
assert(new Set(original).size===3 && section.textContent.includes('20 % от широкого'), 'Ожидались три разных толщины');
change(hardness, -1);
const soft = images();
await shot('soft');
change(hardness, 1);
const hard = images();
await shot('hard');
for (const i of [0,2]) assert(original[i]===soft[i] && soft[i]===hard[i], 'Жёсткость сдвинула крайние образцы');
assert(new Set([original[1],soft[1],hard[1]]).size===3, 'Жёсткость должна менять среднюю надпись');
change(ratio, 1);
assert(app.settings.fountain.contrast===0 && slant.disabled && images().every((url,i)=>url!==hard[i]), 'При 100 % все направления равноправны');
assert(low.value==='2' && high.value==='10' && Math.abs(app.ink.width-6)<1e-8, 'Процент тонкого штриха сдвинул границы широкого');
change(ratio, .2);
change(slant, 35);
assert(app.settings.fountain.slant===-35 && section.textContent.includes('35° вправо') &&
  images().every((url,i)=>url!==hard[i]), 'Направление широкого хода вправо');
app.changeLanguage('en');
app.chooseColor('#ffffff');
assert(section.textContent.includes('Medium pressure') && section.textContent.includes('35° right') &&
  samples.every(c=>c.classList.contains('dark-paper')), 'Перевод и видимость белых образцов');
await shot('white');
app.changeLanguage('ru');
app.chooseColor('#315ca8');
change(slant, -25);
assert(section.textContent.includes('25° влево') && app.settings.fountain.slant===25, 'Наклон влево');
test.key('F2');
assert(low.value==='2,2' && high.value==='11' && document.querySelector('.toast').textContent.includes('2,2–11'), 'F2 меняет обе границы пера');
test.key('F1');
assert(low.value==='2' && high.value==='10', 'F1 вернула прежний диапазон');
edit(low, 10);
assert(hardness.disabled && new Set(images()).size===1 && !ratio.disabled, 'При равных границах меняется только направление и пропорция');
await shot('fixed');
edit(low, 2);
change(slant, 0);
change(hardness, 0);
assert(!hardness.disabled && section.textContent.includes('0°'), 'Вертикальное перо');
const stroke = (p, vertical, sign=1) => {
  const x = vertical ? 424 : 375, y = 130 + p*200;
  for (let d=0; d<=120; d+=3) test.pointer(d?'pointermove':'pointerdown',x+(vertical?0:d),y+(vertical?d*sign:0),p);
  test.pointer('pointerup',x+(vertical?0:120),y+(vertical?120*sign:0),0);
  const o = [...app.doc.values()].at(-1);
  const angle = (vertical?Math.PI/2:0) - o.nibAngle;
  return o.pts.at(-1) * Math.hypot(Math.sin(angle), o.nibAspect*Math.cos(angle));
};
const widths = [0,.5,1].map(p=>[stroke(p,true),stroke(p,false)]);
for (const [i,[wide,thin]] of widths.entries()) {
  assert(Math.abs(wide-(2+4*i)) < .001 && Math.abs(thin-wide*.2) < .001, 'Толщина на холсте '+[i,wide,thin]);
}
change(hardness, .64);
change(smoothing, .72);
const nib = app.settings.fountain;
await app.flushSettings();
const saved = await app.platform.loadSettings();
assert(saved.fountain.curve===.64 && saved.fountain.width===nib.width && saved.fountain.contrast===nib.contrast &&
  saved.fountain.smoothing===.72 && saved.pen.smoothing===penSmoothing, 'Сохранение пресета пера');
edit(low, '0,05'); edit(high, 216); change(ratio, .06);
const top = samples[0];
const pixels = top.getContext('2d').getImageData(0,0,top.width,top.height).data;
let visible = 0;
for (let i=0; i<pixels.length; i+=4) if (pixels[i+3]>16 && pixels[i]<130) visible++;
assert(visible>100, 'На краю шкалы верхняя надпись должна оставаться видимой');
await shot('extreme');
const pen = JSON.stringify(app.settings.pen);
app.settings.input.predict=true;
const calligraphy = section.querySelector('input[type=checkbox]');
assert(!calligraphy.checked, 'При первом запуске доступно обычное перо');
const previous = JSON.stringify(nib), ordinary = images(), ink = app.ink.color;
calligraphy.click();
assert(calligraphy.checked && low.value==='2,2' && high.value==='5,6' && +ratio.value===.2 &&
  +hardness.value===.16 && +slant.value===-20 && +smoothing.value===.51 && section.textContent.includes('Каллиграфия'),
  'Параметры каллиграфического пера');
assert(images().every((url,i)=>url!==ordinary[i]) && Math.abs(app.ink.width-3.9)<1e-8 && app.ink.color===ink,
  'Образцы и ширина курсора следуют за выбором пера, цвет остаётся прежним');
await shot('calligraphy');
test.key('F2');
assert(low.value==='2,42' && high.value==='6,16', 'F2 меняет обе границы каллиграфического пера');
test.key('F1');
edit(low, 3); edit(high, 7); change(ratio,.16); change(slant,0); change(smoothing,.63);
assert(Math.abs(stroke(1,true)-7)<.001 && Math.abs(stroke(1,false)-7*.16)<.001 && Math.abs(stroke(1,true,-1)-7*.16)<.001,
  'Штрихи на холсте следуют за настройками каллиграфии');
const custom = images();
calligraphy.click();
assert(JSON.stringify(nib)===previous && images().every((url,i)=>url===ordinary[i]),
  'Отключение каллиграфии вернуло исходное перо со всеми настройками');
calligraphy.click();
assert(images().every((url,i)=>url===custom[i]), 'Настройки каллиграфии запомнились отдельно');
await app.flushSettings();
const script = (await app.platform.loadSettings()).calligraphy;
assert(script.enabled && script.smoothing===.63 && script.slant===0, 'Каллиграфия сохранилась в профиле');
section.querySelector('button').click();
assert(calligraphy.checked && high.value==='5,6' && +slant.value===-20 && JSON.stringify(nib)===previous,
  'Сброс изменил только активное перо');
calligraphy.click();
section.querySelector('button').click();
assert(low.value==='2,2' && high.value==='9' && +ratio.value===.18 && +hardness.value===.16 &&
  +slant.value===-15 && +smoothing.value===.41 && section.textContent.includes('15° влево'), 'Сброс всех параметров пера');
assert(JSON.stringify(app.settings.pen)===pen && app.settings.input.predict && !section.querySelector('.nib-direction'),
  'Сброс пера сохранил настройки ручки, под ползунком остались только образцы письма');
await app.flushSettings();
assert((await app.platform.loadSettings()).fountain.slant===15, 'Сброс пера сохранён в профиле');
await shot('defaults');
return {ok:true, widths};
