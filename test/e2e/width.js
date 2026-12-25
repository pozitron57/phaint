// F1/F2 меняют текущую толщину каждого инструмента и пропорционально меняют выделение.
const {app, test} = window.__phaint;
const assert = (ok, message) => { if (!ok) throw new Error(message); };
const brush = app.panels.brush;
const slider = () => [...brush.el.querySelectorAll('fieldset:not([hidden]) input[type=range]')]
  .find(input => input.closest('label').querySelector('.row-label span').textContent ===
    (app.tool.id === 'eraser' ? 'Размер ластика' : 'Толщина'));
const setWidth = width => {
  const input = slider();
  input.value = String(width);
  input.dispatchEvent(new Event('input', {bubbles:true}));
};
const relative = () => [...brush.el.querySelectorAll('fieldset:not([hidden]) input[type=range]')]
  .find(input => ['От исходной толщины','Of original width'].includes(input.closest('label').querySelector('.row-label span').textContent));
const shotScale=async name=>{
  const {x,y,width,height}=relative().closest('fieldset').getBoundingClientRect();
  await test.shot(name,{x:Math.floor(x)-6,y:Math.floor(y)-6,width:Math.ceil(width)+12,height:Math.ceil(height)+12});
};
const drag = (input, ...values) => {
  const box=input.getBoundingClientRect();
  const move=(type,v)=>input.dispatchEvent(new PointerEvent(type,{
    bubbles:true,cancelable:true,pointerId:40,pointerType:'pen',button:0,
    clientX:box.left+8+(box.width-16)*(v-Number(input.min))/(input.max-input.min),
    clientY:box.top+box.height/2,
  }));
  move('pointerdown',values[0]);
  for(const value of values.slice(1))move('pointermove',value);
  move('pointerup',values.at(-1));
};
const checkScale = (strokes,scale) => {
  for(const o of strokes){
    const n=app.doc.get(o.id);
    assert(o.pts.every((v,i)=>n.pts[i]===(i%3===2?Math.fround(v*scale):v)),'Точный профиль и ось штриха '+o.id);
    if(o.dash)assert(n.dash.length===o.dash.length*scale&&n.dash.gap===o.dash.gap*scale,'Штрихи и промежутки масштабируются от исходных');
  }
};
test.key('KeyB');
// Две границы ручки проверяются отдельно в pen-range.
for (const id of ['line','arrow','coordinates','ellipse','sine','parabola','hyperbola','adiabat','marker']) {
  app.selectTool(id, false);
  const input = slider();
  const max = id === 'marker' ? '240' : '60';
  assert(input?.min === '0.3' && input.max === max && input.step === '0.05', 'Шкала в панели B у ' + id);
  setWidth(Number(max)); test.key('F2');
  assert(input.value === max, 'Верхняя граница у ' + id);
  const min = id === 'marker' ? 2 : .3;
  setWidth(min); test.key('F1');
  assert(Number(input.value) === min, 'Нижняя граница клавиш у ' + id);
  setWidth(id === 'line' ? 2.8 : 2.85);
  test.key('F2');
  const expected = id === 'line' || id === 'marker' ? 3.1 : 3.15;
  assert(Number(input.value) === expected && app.ink.width === expected, 'Шаг от текущей толщины у ' + id);
}
app.selectTool('eraser', false);
assert(slider().min === '2' && slider().max === '120' && slider().step === '1', 'Диапазон ластика');
setWidth(24); test.key('F2');
assert(app.settings.eraser.width === 26.4, 'Прежний шаг ластика');
app.closePanels();
app.settings.snapToGrid = false;
app.view.restore({x:app.view.width/app.view.dpr/2,y:app.view.height/app.view.dpr/2,scale:1,rotSteps:0});
const draw = async (id, points) => {
  app.selectTool(id, false);
  await test.pen(points, 2);
  return [...app.doc.values()].at(-1);
};
const line = await draw('line', [[450,285,.5],[750,285,.5]]);
const axes = await draw('coordinates', [[780,460,.5],[470,350,.5]]);
assert(line.pts[2] === Math.fround(3.1) && axes.pts[2] === Math.fround(3.15), 'Линия и координаты сохранили свои толщины');
Object.assign(app.settings.pen,{pressure:1,curve:0});
const pen = await draw('pen', [[450,515,.12],[590,535,.9],[750,515,.55]]);
const widths = o => o.pts.filter((_, i) => i % 3 === 2);
const original = widths(pen), peak = Math.max(...original);
assert(peak > original[0], 'Штрих содержит переменный нажим');
app.selectTool('select', false);
app.selection.showObjects([line, axes, pen]);
test.key('KeyB');
test.key('F2');
const currentWidth = o => app.doc.get(o.id).pts[2];
assert(currentWidth(line) === Math.fround(line.pts[2]*1.1) && currentWidth(axes) === Math.fround(axes.pts[2]*1.1), 'F2 меняет толщины в выделении пропорционально');
assert(widths(app.doc.get(pen.id)).every((w,i) => Math.abs(w - original[i]*1.1) < .00001), 'Профиль нажима в выделении');
const afterKey=[...app.selection.objects];
assert(!slider()&&relative()?.value==='100','Фигура первой в смешанном выделении, шкала относительная');
drag(relative(),120,195,53,99,125);
checkScale(afterKey,1.25);
assert(relative().value==='125','После жеста виден суммарный процент');
await shotScale('scale-ru');
await test.idle();
await test.shot('selection');
app.undo();assert(afterKey.every(o=>app.doc.get(o.id)===o)&&relative().value==='100','Жест отменяется целиком, исходная толщина обновлена');
app.undo();
assert([line,axes,pen].every(o => app.doc.get(o.id) === o), 'Две отмены вернули точную геометрию');
app.selection.showObjects([line,axes]);
assert(!relative()&&slider().value==='3.1','У фигур осталась абсолютная толщина');
const ratio=currentWidth(axes)/currentWidth(line);
setWidth(3.75);
assert(currentWidth(line)===3.75&&currentWidth(axes)===Math.fround(3.75*ratio),'Абсолютный ползунок сохраняет отношение толщин');
app.undo();
app.closePanels();
// У ручки нажим меняет ширину от 0,05 до 0,25, у пера связка тоньше 0,05.
Object.assign(app.settings.pen,{width:.15,pressure:2/3,curve:0,smoothing:0,speed:0,taper:0});
const thin = await draw('pen', [[450,560,0],[590,580,1]]);
Object.assign(app.settings.fountain,{width:.08,pressure:0,contrast:1,slant:0,smoothing:0});
const nib = await draw('fountain', [[650,560,.5],[650,600,.5]]);
assert(thin.pts[2]===Math.fround(.05) && thin.pts.at(-1)===Math.fround(.25) && nib.pts[2]===Math.fround(.02), 'Тонкие штрихи D и F');
app.selectTool('select',false);
app.selection.showObjects([thin,nib]);
for (const key of ['F1','F2']) {
  test.key(key);
  for (const o of [thin,nib]) {
    const updated=widths(app.doc.get(o.id));
    assert(widths(o).every((w,i)=>updated[i]===Math.fround(key==='F1'?(w<.05?w:Math.max(.05,w/1.1)):w*1.1)), key+' меняет тонкое письмо без скачков');
  }
  app.undo();
  assert([thin,nib].every(o=>app.doc.get(o.id)===o), 'Одна отмена возвращает оба штриха после '+key);
}
test.key('KeyB');
assert(relative()?.value==='100'&&!slider(),'Самый тонкий штрих не задаёт положение ручки');
const savedState=app.history.state;
drag(relative(),100);
assert(app.history.state===savedState,'Касание 100 % не меняет документ');
drag(relative(),101,197,58,99,110);checkScale([thin,nib],1.1);
drag(relative(),130,175);checkScale([thin,nib],1.75);
app.changeLanguage('en');
assert(relative().value==='175'&&relative().closest('label').textContent.includes('Of original width'),'Перевод сохраняет значение');
await shotScale('scale-en');
app.changeLanguage('ru');
test.key('F1');assert(relative().value==='100','F1 обновляет исходную толщину');
const fromF1=[...app.selection.objects];drag(relative(),133);checkScale(fromF1,1.33);
test.key('F2');assert(relative().value==='100','F2 обновляет исходную толщину');
const fromF2=[...app.selection.objects];drag(relative(),148);checkScale(fromF2,1.48);
app.selection.show(app.doc.get(nib.id));
assert(relative().value==='100','После смены выделения новая точка отсчёта');
app.setLinePattern('dash');
const dash=app.selection.selected;
drag(relative(),30,53,116,95);
checkScale([dash],.95);
drag(relative(),1);
const tiny=app.selection.selected;
const file=await app.files.worker.run('phaint',app.files.snapshot());
const opened=await app.files.worker.run('open-phaint',file.bytes);
const decoded=opened.objects.find(o=>o.id===tiny.id);
assert(tiny.pts[2]===Math.fround(dash.pts[2]*.01)&&decoded.pts[2]===tiny.pts[2]&&decoded.dash.gap===tiny.dash.gap,'Тонкий пунктир при 1 % открывается без изменений');
drag(relative(),107,100);
assert(app.selection.selected===dash,'Возврат к 100 % точно восстанавливает штрих');
app.closePanels();
const marker=await draw('marker',[[450,650,.5],[750,650,.5]]);
app.selectTool('select',false);app.selection.show(marker);test.key('KeyB');
assert(!relative()&&slider().max==='240','Маркер сохраняет абсолютную шкалу');
app.selection.showObjects([marker,dash,line]);
assert(!slider()&&relative().value==='100','Шкала смешанного выделения не зависит от того, что первым выбран маркер');
drag(relative(),127,143);checkScale([marker,dash,line],1.43);
// Правки при том же выделении не должны незаметно умножать масштаб.
test.key('KeyE');
const red=app.selection.objects.map(o=>o.color);
assert(relative().value==='143'&&red.every(c=>c===red[0])&&red[0]!==line.color,'Смена цвета не меняет точку отсчёта');
app.selection.markerOpacity(.42);
test.key('Digit3');
const dotted=app.selection.objects;
assert(relative().value==='143'&&dotted.every(o=>o.dash?.dots),'Смена вида линии и прозрачности сохраняет масштаб');
drag(relative(),128,100);
for(const [i,o] of [marker,dash,line].entries()){
  const n=app.doc.get(o.id);
  assert(o.pts.every((v,j)=>v===n.pts[j])&&n.color===red[i],'100 % восстанавливает исходное письмо и сохраняет новый цвет');
  assert(n.dash?.dots&&Math.abs(n.dash.gap-dotted[i].dash.gap/1.43)<1e-6,'Сохранены точки с новым интервалом');
}
assert(app.doc.get(marker.id).opacity===.42,'Восстановление ширины не отменило прозрачность');
drag(relative(),125);
const beforeMove=app.selection.objects;
app.closePanels();
test.key('ArrowRight');app.selection.finishNudge();
test.key('KeyB');
const moved=app.selection.objects;
assert(relative().value==='125'&&moved[0].ox!==beforeMove[0].ox,'Перенос при закрытой панели сохраняет масштаб');
drag(relative(),125,100);
assert(app.selection.objects.every((o,i)=>o.ox===moved[i].ox),'Возврат к 100 % не перемещает выделение');
drag(relative(),125);
test.key('KeyW');app.undo();
assert(relative().value==='100'&&app.doc.get(line.id).color===red[0],'Undo смены цвета задаёт новую толщину');
app.redo();
assert(relative().value==='100'&&app.doc.get(line.id).color!==red[0],'Redo задаёт новую толщину');
return {ok:true};
