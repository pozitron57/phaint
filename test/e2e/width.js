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
const ratio = currentWidth(axes) / currentWidth(line);
setWidth(3.75);
assert(currentWidth(line) === 3.75 && currentWidth(axes) === Math.fround(3.75*ratio), 'Ползунок сохраняет отношение толщин');
await test.idle();
await test.shot('selection');
app.undo(); app.undo();
assert([line,axes,pen].every(o => app.doc.get(o.id) === o), 'Две отмены вернули точную геометрию');
app.closePanels();
// У ручки нажим меняет ширину от 0,05 до 0,15, у пера связка тоньше 0,05.
Object.assign(app.settings.pen,{width:.15,pressure:2/3,curve:0,smoothing:0,speed:0,taper:0});
const thin = await draw('pen', [[450,560,0],[590,580,1]]);
Object.assign(app.settings.fountain,{width:.08,pressure:0,contrast:1,slant:0,smoothing:0});
const nib = await draw('fountain', [[650,560,.5],[650,600,.5]]);
assert(thin.pts[2]===Math.fround(.05) && thin.pts.at(-1)===Math.fround(.15) && nib.pts[2]===Math.fround(.02), 'Тонкие штрихи D и F');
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
return {ok:true};
