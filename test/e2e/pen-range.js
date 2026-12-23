// Одна шкала, две границы и зависимость образца и настоящего штриха от жёсткости.
const {app, test} = window.__phaint;
const assert = (ok, message) => { if (!ok) throw new Error(message); };
const close = (x,y) => Math.abs(x-y) < 1e-5;
app.selectTool('pen', false);
app.settings.grid.enabled = false;
app.settings.pen.smoothing = .22;
app.settings.pen.speed = .6;
test.key('KeyB');
const panel = app.panels.brush.el;
const section = panel.querySelector('.pen-width').closest('fieldset');
const track = section.querySelector('.pen-range'), rail = track.querySelector('.range-rail');
const [min, max] = track.querySelectorAll('input[type=range]');
const [low, high] = section.querySelectorAll('.range-values input');
const curve = section.querySelector('[aria-label="Жёсткость ручки"]');
const sample = section.querySelector('.pen-sample');
const change = (el, v) => {
  el.value = String(v);
  el.dispatchEvent(new Event('input', {bubbles:true}));
};
const edit = (el, text) => {
  el.focus();
  el.value = text;
  el.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter',code:'Enter',bubbles:true}));
};
const shot = async name => {
  const {x,y,width} = panel.getBoundingClientRect();
  const height = section.getBoundingClientRect().bottom - y + 10;
  await test.shot(name, {x:Math.floor(x)-6,y:Math.floor(y)-6,width:Math.ceil(width)+12,height:Math.ceil(height)+8});
};
const center = el => {const r = el.getBoundingClientRect();return r.left+r.width/2;};
const drag = (from, to, end='pointerup', target=track) => {
  for (const [type,x] of [['pointerdown',from],['pointermove',to],[end,to]]) {
    (type === 'pointerdown'?target:window).dispatchEvent(new PointerEvent(type,{
      pointerId:71,pointerType:'pen',button:0,buttons:type===end?0:1,clientX:x,
      clientY:target.getBoundingClientRect().top+(type==='pointerdown'?10:200),bubbles:true,cancelable:true
    }));
  }
};
const middle = () => {
  const col = sample.getContext('2d').getImageData(sample.width/2,0,1,sample.height).data;
  return col.filter((v,i)=>i%4===3 && v>127).length;
};
const widths = () => [...app.doc.values()].at(-1).pts.filter((_,i)=>i%3===2);
const bounds = (a,b) => close(+min.value,a) && close(+max.value,b);
assert(!section.hidden && bounds(1.4,6) && track.querySelectorAll('input').length===2, 'Один ползунок с границами исходного профиля');
assert(![...panel.querySelectorAll('fieldset:not([hidden]) legend')].some(l=>l.textContent==='Толщина'), 'Старая толщина скрыта');
edit(low,'0,92'); edit(high,'8.28');
assert(bounds(.92,8.28) && close(app.ink.width,4.6), 'Точная настройка обеих границ '+[low.value,high.value,min.value,max.value,app.ink.width]);
low.focus(); low.value='2';
low.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true}));
assert(bounds(.92,8.28) && low.value==='0,92' && !panel.hidden, 'Esc в поле отменяет ввод и оставляет панель открытой');
const samples = [];
for (const [name, hardness] of [['soft',-.7],['linear',0],['hard',.7]]) {
  change(curve, hardness);
  assert(bounds(.92,8.28), 'Жёсткость сдвинула границы');
  await test.pen([[430, 100, .5]], 1);
  samples.push([middle(),widths()[0]]);
  await shot(name);
}
for (const k of [0,1]) assert(samples[0][k]>samples[1][k] && samples[1][k]>samples[2][k], 'Слева мягче, справа жёстче');
assert(close(samples[1][1],4.6), 'У линейной ручки на половине нажима середина диапазона');
const initial = sample.toDataURL();
test.key('KeyE');
assert(initial!==sample.toDataURL(), 'Активный цвет должен сразу менять образец');
app.chooseColor('#ffffff');
assert(sample.classList.contains('dark-paper'), 'Белый штрих должен быть видим');
app.changeLanguage('en');
assert(section.textContent.includes('Light pressure') && curve.getAttribute('aria-label')==='Pen firmness', 'Смена языка панели');
await shot('white');
app.changeLanguage('ru');
test.key('KeyQ');
const [a,b] = rail.querySelectorAll('.range-thumb');
const r = rail.getBoundingClientRect();
drag(center(a), r.left-30, 'pointercancel');
assert(bounds(.05,8.28), 'Минимум изменён отдельно, отмена отпустила ручку');
drag(center(b), r.right+50);
assert(bounds(.05,120), 'Максимум изменён отдельно за пределами полосы');
test.key('F1');
assert(+min.value===.05 && +max.value<120, 'F1 уменьшает максимум, когда минимум дошёл до края');
change(min, 2); change(max, 10);
test.key('F2');
assert(bounds(2.2,11) && document.querySelector('.toast').textContent.includes('2,2–11'), 'F2 показывает и меняет диапазон');
test.key('F1');
assert(bounds(2,10), 'F1 вернул обе границы');
drag(center(a), r.right+20);
assert(bounds(10,10) && curve.disabled, 'При встрече ручки не пересекаются');
await shot('constant');
await test.pen([[460,140,.01],[630,140,1],[990,140,.1]],1);
assert(widths().every(w=>w===10), 'При сведённых ручках толщина постоянна при движении');
drag(center(a),center(a)-35);
assert(+min.value<10 && +max.value===10 && !curve.disabled, 'Из совпадения влево уходит минимум');
drag(center(b),r.left-10);
assert(min.value===max.value, 'Верхняя граница не проходит сквозь нижнюю');
drag(center(b),center(b)+30);
assert(+max.value>+min.value, 'Из совпадения вправо уходит максимум');
change(min, 1.5); change(max, 8);
app.settings.pen.speed = 1;
app.settings.pen.taper = .75;
await test.pen([[425,185,.01],[515,185,.01],[665,185,.02],[825,185,1],[995,185,1]],1);
assert(widths().every(w=>w>=1.5 && w<=8) && widths().some(w=>w>1.5), 'Быстрый штрих и оба конца в пределах диапазона');
app.selectTool('fountain',false);
assert(section.hidden && !panel.querySelector('.nib-sample').closest('fieldset').hidden, 'Отдельное перо сохранило прежние настройки');
app.selectTool('pen',false);
assert(bounds(1.5,8), 'Возврат к ручке сохранил границы');
await app.flushSettings();
const saved = await app.platform.loadSettings();
assert(close(saved.pen.width,4.75) && close(saved.pen.curve,.7) && close(saved.pen.pressure,6.5/9.5), 'Сохранение профиля');
const fountain = JSON.stringify(app.settings.fountain);
app.chooseColor('#c9514e');
app.settings.input.predict=true;
app.panels.brush.sync();
section.querySelector('button').click();
assert(bounds(1.4,6) && +curve.value===.82 && app.settings.pen.smoothing===.39 &&
  app.settings.pen.taper===0 && app.settings.pen.speed===0 && !section.querySelector('input[type=checkbox]').checked,
  'Кнопка восстановила все параметры обычной ручки');
assert(app.ink.color==='#c9514e' && JSON.stringify(app.settings.fountain)===fountain,'Сброс ручки сохранил цвет и перо');
await app.flushSettings();
const reset = await app.platform.loadSettings();
assert(reset.pen.width===3.7 && reset.pen.curve===.82 && !reset.input.predict,'Сброс ручки сохранён в профиле');
await shot('defaults');

// Один и тот же ход Wacom во всех трёх положениях. На краях нажима — по одному отсчёту.
edit(low,'1,54'); edit(high,'6,6');
const slider = curve.getBoundingClientRect(), response = [];
for (const [i,x] of [slider.left,center(curve),slider.right].entries()) {
  drag(center(curve), x, 'pointerup', curve);
  const y = 260 + i*52;
  await test.pen([[430,y,.5],[530,y,.5]],1);
  const mid = widths()[0];
  await test.pen(Array.from({length:81},(_,j)=>[560+j*5,y,.1+j/100]),1);
  const w = widths();
  assert(close(w[0],1.54) && close(w.at(-1),6.6), 'Ручка не достигла обеих границ при жёсткости '+curve.value);
  response.push([+curve.value,mid]);
}
assert(response[0][1]>6.5 && close(response[1][1],4.07) && response[2][1]<1.64, 'Разница отклика при половине нажима');
await app.flushSettings();
assert((await app.platform.loadSettings()).pen.curve===1.8, 'Сохранение максимальной жёсткости ручки');
await test.idle();
await test.shot('response',{x:410,y:238,width:570,height:148});
return {ok:true,samples,response};
