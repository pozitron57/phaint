// Общая шкала толщины в панели B, при рисовании и в выделении.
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
for (const id of ['pen','line','arrow','coordinates','ellipse','sine','parabola','hyperbola','adiabat','marker']) {
  app.selectTool(id, false);
  const input = slider();
  const max = id === 'marker' ? '240' : '60';
  assert(input?.min === '0.3' && input.max === max && input.step === '0.05', 'Шкала в панели B у ' + id);
  setWidth(Number(max)); test.key('F2');
  assert(input.value === max, 'Верхняя граница у ' + id);
  setWidth(.3); test.key('F1');
  assert(input.value === '0.3', 'Нижняя граница у ' + id);
  setWidth(id === 'line' ? 2.8 : 2.6); test.key('F2');
  assert(input.value === '2.85' && app.ink.width === 2.85, 'Общая остановка у ' + id);
  test.key('F2'); test.key('F1');
  assert(input.value === '2.85', 'Обратный ход у ' + id);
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
assert(line.pts[2] === Math.fround(2.85) && axes.pts[2] === line.pts[2], 'Линия и координаты одинаковой толщины');
app.settings.pen.pressure = 1;
const pen = await draw('pen', [[450,515,.12],[590,535,.9],[750,515,.55]]);
const widths = o => o.pts.filter((_, i) => i % 3 === 2);
const original = widths(pen), peak = Math.max(...original);
assert(peak > original[0], 'Штрих содержит переменный нажим');
app.selectTool('select', false);
app.selection.showObjects([line, axes, pen]);
test.key('KeyB');
test.key('F2');
assert(app.doc.get(line.id).pts[2] === Math.fround(3.15) && app.doc.get(axes.id).pts[2] === Math.fround(3.15), 'Шаг выделения');
assert(widths(app.doc.get(pen.id)).every((w,i) => Math.abs(w - original[i]*3.15/line.pts[2]) < .00001), 'Отношение толщин и профиль нажима в выделении');
setWidth(3.75);
assert(app.doc.get(line.id).pts[2] === 3.75 && app.doc.get(axes.id).pts[2] === 3.75, 'Ползунок задаёт дробную толщину');
await test.idle();
await test.shot('selection');
app.undo(); app.undo();
assert([line,axes,pen].every(o => app.doc.get(o.id) === o), 'Две отмены вернули точную геометрию');
return {ok:true};
