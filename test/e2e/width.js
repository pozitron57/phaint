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
for (const id of ['pen','line','arrow','coordinates','ellipse','sine','parabola','hyperbola','adiabat','marker','eraser']) {
  app.selectTool(id, false);
  const input = slider();
  assert(input?.min === '1' && input.max === '100' && input.step === '1', 'Шкала в панели B у ' + id);
  setWidth(99);
  test.key('F2'); test.key('F2');
  assert(input.value === '100', 'Верхняя граница у ' + id);
  setWidth(1);
  test.key('F1'); test.key('F2');
  assert(input.value === '2', 'Нижняя граница и шаг у ' + id);
}
app.closePanels();
app.settings.snapToGrid = false;
app.view.restore({x:app.view.width/app.view.dpr/2,y:app.view.height/app.view.dpr/2,scale:1,rotSteps:0});
const draw = async (id, points) => {
  app.selectTool(id, false);
  test.key('F2');
  await test.pen(points, 2);
  return [...app.doc.values()].at(-1);
};
const line = await draw('line', [[450,285,.5],[750,285,.5]]);
const axes = await draw('coordinates', [[780,460,.5],[470,350,.5]]);
assert(line.pts[2] === 3 && axes.pts[2] === 3, 'Линия и координаты одинаковой толщины');
app.settings.pen.pressure = 1;
const pen = await draw('pen', [[450,515,.12],[590,535,.9],[750,515,.55]]);
const widths = o => o.pts.filter((_, i) => i % 3 === 2);
const original = widths(pen), peak = Math.max(...original);
assert(peak > original[0], 'Штрих содержит переменный нажим');
app.selectTool('select', false);
app.selection.showObjects([line, axes, pen]);
test.key('KeyB');
test.key('F2');
assert(app.doc.get(line.id).pts[2] === 4 && app.doc.get(axes.id).pts[2] === 4, 'Шаг выделения');
const target = Math.round(peak) + 1;
assert(widths(app.doc.get(pen.id)).every((w,i) => Math.abs(w - original[i]*target/peak) < .00001), 'Профиль нажима при смене толщины');
setWidth(9);
assert([line,axes,pen].every(o => Math.max(...widths(app.doc.get(o.id))) === 9), 'Одинаковая толщина у выделения');
await test.idle();
await test.shot('selection');
app.undo(); app.undo();
assert([line,axes,pen].every(o => app.doc.get(o.id) === o), 'Две отмены вернули точную геометрию');
return {ok:true};
