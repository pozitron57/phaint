// Две границы, три строки по рукописному SVG и отклик ручки на холсте.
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
const mediumWidth = () => curve.closest('label').querySelector('.row-label span:last-child').textContent;
const rows = [...section.querySelectorAll('.pen-sample')];
const images = () => rows.map(c => c.toDataURL());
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
  const events = from===to ? [['pointerdown',from],[end,to]] : [['pointerdown',from],['pointermove',to],[end,to]];
  for (const [type,x] of events) {
    (type === 'pointerdown'?target:window).dispatchEvent(new PointerEvent(type,{
      pointerId:71,pointerType:'pen',button:0,buttons:type===end?0:1,clientX:x,
      clientY:target.getBoundingClientRect().top+(type==='pointerdown'||from===to?10:200),bubbles:true,cancelable:true
    }));
  }
};
// Измеряем площадь синих чернил без подложки и вспомогательной линии.
const inkArea = canvas => {
  const pixels = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
  let area = 0;
  for (let i=0; i<pixels.length; i+=4) if (pixels[i]<130) area+=pixels[i+3]/255;
  return area;
};
const widths = () => [...app.doc.values()].at(-1).pts.filter((_,i)=>i%3===2);
const bounds = (a,b) => close(+min.value,a) && close(+max.value,b);
assert(!section.hidden && bounds(1.4,6) && track.querySelectorAll('input').length===2, 'Один ползунок с границами исходного профиля');
assert(rows.length===3 && rows.every((c,i)=>c.clientWidth && c.clientHeight &&
  (!i || c.getBoundingClientRect().top >= rows[i-1].getBoundingClientRect().bottom)),
  'Три видимых образца ручки друг под другом');
assert(rows.map(c=>c.getAttribute('aria-label')).join('|')==='Слабый нажим|Средний нажим|Сильный нажим',
  'Подписи трёх уровней нажима ручки');
const areas = rows.map(inkArea);
assert(areas[0]>0 && areas[0]<areas[1] && areas[1]<areas[2], 'На образцах ручки растёт толщина штрихов');
// В приложенной формуле на 37 % ширины строки видны обе черты знака равенства.
for (const canvas of rows) {
  const column = canvas.getContext('2d').getImageData(Math.floor(canvas.width*.37),0,1,canvas.height).data;
  let bands = 0, inside = false;
  for (let i=0; i<column.length; i+=4) {
    const ink = column[i]<130 && column[i+3]>64;
    if (ink && !inside) bands++;
    inside = ink;
  }
  assert(bands===2, 'В образце ручки должны различаться обе черты знака равенства');
}
assert(![...panel.querySelectorAll('fieldset:not([hidden]) legend')].some(l=>l.textContent==='Толщина'), 'Старая толщина скрыта');
edit(low,'0,92'); edit(high,'8.28');
assert(bounds(.92,8.28) && close(app.ink.width,4.6), 'Точная настройка обеих границ '+[low.value,high.value,min.value,max.value,app.ink.width]);
low.focus(); low.value='2';
low.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true}));
assert(bounds(.92,8.28) && low.value==='0,92' && !panel.hidden, 'Esc в поле отменяет ввод и оставляет панель открытой');
const samples = [], original = images();
for (const [name, hardness] of [['soft',-.7],['linear',0],['hard',.7]]) {
  change(curve, hardness);
  assert(bounds(.92,8.28), 'Жёсткость сдвинула границы');
  for (const i of [0,2]) assert(rows[i].toDataURL()===original[i], 'Жёсткость изменила крайние строки ручки');
  await test.pen([[430, 100, .5]], 1);
  samples.push([inkArea(rows[1]),widths()[0]]);
  await shot(name);
}
for (const k of [0,1]) assert(samples[0][k]>samples[1][k] && samples[1][k]>samples[2][k], 'Слева мягче, справа жёстче');
assert(close(samples[1][1],4.6), 'У линейной ручки на половине нажима середина диапазона');
const initial = images();
test.key('KeyE');
assert(images().every((url,i)=>url!==initial[i]), 'Активный цвет должен сразу менять все три строки ручки');
app.chooseColor('#ffffff');
assert(rows.every(c=>c.classList.contains('dark-paper')), 'Белые штрихи должны быть видимы во всех строках');
app.changeLanguage('en');
assert(rows.map(c=>c.getAttribute('aria-label')).join('|')==='Light pressure|Medium pressure|Firm pressure' &&
  curve.getAttribute('aria-label')==='Pen firmness', 'Смена языка панели и трёх образцов ручки');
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
assert(bounds(10,10) && curve.disabled && new Set(images()).size===1, 'При совпадении границ все три строки одинаковы');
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
assert(section.hidden && !panel.querySelector('.nib-sample').closest('fieldset').hidden, 'В F видны только образцы пера');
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

edit(low,'1,54'); edit(high,'6,6');
change(curve,0);
assert(mediumWidth()==='4,07 при 50 %', 'Показание ручки при среднем нажиме');
app.changeLanguage('en');
assert(mediumWidth()==='4.07 at 50%', 'Перевод показания при среднем нажиме');
app.changeLanguage('ru');

// Захват за край кружка не должен менять жёсткость, пока перо не сдвинулось.
const slider = curve.getBoundingClientRect(), response = [];
const travel = slider.width-16, grab = center(curve)+6;
drag(grab, grab, 'pointerup', curve);
assert(+curve.value===0 && app.settings.pen.curve===0, 'Касание края бегунка сдвинуло жёсткость');
drag(grab, grab+travel/60, 'pointerup', curve);
assert(close(+curve.value,.06) && close(app.settings.pen.curve,.06), 'При движении потерялось смещение захвата');
change(curve,0);

// Один и тот же ход Wacom через каждую четверть шкалы. На краях нажима — по одному отсчёту.
for (const [i,x] of [slider.left,center(curve)-travel/4,center(curve),center(curve)+travel/4,slider.right].entries()) {
  drag(center(curve), x, 'pointerup', curve);
  const y = 260 + i*26;
  await test.pen([[430,y,.5],[530,y,.5]],1);
  const mid = widths()[0];
  const expected = 1.54+(6.6-1.54)*(.875-i*.75/4);
  assert(close(+curve.value,-1.8+i*.9) && close(mid,expected), 'Неравномерный шаг толщины ручки при половине нажима '+[curve.value,mid]);
  await test.pen(Array.from({length:81},(_,j)=>[560+j*5,y,.1+j/100]),1);
  const w = widths();
  assert(close(w[0],1.54) && close(w.at(-1),6.6), 'Ручка не достигла обеих границ при жёсткости '+curve.value);
  response.push([+curve.value,mid]);
}
await app.flushSettings();
assert((await app.platform.loadSettings()).pen.curve===1.8, 'Сохранение максимальной жёсткости ручки');
await test.idle();
await test.shot('response',{x:410,y:238,width:570,height:148});
return {ok:true,samples,response};
