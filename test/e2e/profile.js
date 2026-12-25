// Узкие места на одинаковых данных в двух сборках. Запуск с --run=test/e2e/profile.js.
// Первый повтор прогревает код. Для замеров с отрисовкой и диском есть npm run load и load:files.
const { app, test, generate } = window.__phaint;
const { doc, history, view } = app;
const assert = (ok, message) => { if (!ok) throw new Error(message); };
const median = times => +times.toSorted((a,b) => a-b)[times.length >> 1].toFixed(2);
const result = {};

// Много разрезов за один жест. Замеряем синхронную работу инструмента и истории.
app.settings.grid.enabled = app.settings.grid.save = false;
view.restore({x:3600, y:0, scale:.15, rotSteps:0});
app.selectTool('eraser', false);
app.settings.eraser.width = 8;
const lines = Array.from({length:1200}, (_,i) => {
  const x = 6*i;
  return {kind:'stroke', id:i+1, z:i+1, ox:x, oy:0, pts:Float32Array.of(0,-140,2,0,140,2),
    color:i%11 ? '#164076' : '#1b9070', brush:'round', bbox:{minX:x-2,minY:-142,maxX:x+2,maxY:142}};
});
const samples = lines.map((o,i) => ({...view.toScreen(o.ox,60*Math.sin(i/25)), pressure:.5, t:i*7}));
const cuts = [];
for (let i=0; i<6; i++) {
  history.clear(); doc.replace(lines); await test.idle();
  const start = performance.now();
  app.tool.begin(samples[0]); app.tool.move(samples.slice(1)); app.tool.end();
  cuts.push(performance.now()-start);
  assert(doc.size===lines.length*2, 'Число фрагментов после разреза');
  await test.idle();
  if (i===5) await test.shot('cut');
  history.undo();
  assert(!history.canUndo && doc.size===lines.length && lines.every(o => doc.get(o.id)===o), 'Отмена прохода');
  history.redo();
  assert(doc.size===lines.length*2, 'Повтор прохода');
}
result.cut = {ms:median(cuts.slice(1)), historyBytes:history.bytes};

// Чтение результата Worker входит в замер. Контрольная сумма считается за его пределами.
history.clear(); doc.replace([]);
app.selectTool('pen', false);
view.restore({x:1870, y:140, scale:.32, rotSteps:0});
generate(500); await test.idle();
const data = app.files.snapshot();
for (const mode of ['working','pressure','phaint']) {
  const source = mode==='pressure' ? {...data, exportOptions:{
    editable:false, svgo:false, quality:'maximum', inkMode:'pressure', inkTolerance:.12
  }} : data;
  const times = [];
  let hash, bytes;
  for (let i=0; i<6; i++) {
    const start = performance.now();
    const file = await app.files.worker.run(mode==='phaint' ? 'phaint' : 'svg', source);
    times.push(performance.now()-start);
    const content = typeof file==='string' ? new TextEncoder().encode(file) : file.bytes;
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', content));
    const current = Array.from(digest, v => v.toString(16).padStart(2,'0')).join('');
    if (hash) assert(current===hash, 'Изменилось содержимое '+mode);
    hash = current;
    bytes = content.length;
  }
  result[mode] = {ms:median(times.slice(1)), bytes, hash};
}

// Выделение при закрытой панели параметров. Сборка следующего кадра в это время не входит.
history.clear(); doc.replace([]);
view.restore({x:640, y:410, scale:1, rotSteps:0});
generate(50000); app.selectTool('select', false); await test.idle();
const select = [];
for (let i=0; i<16; i++) {
  const start = performance.now();
  app.selection.selectAll();
  select.push(performance.now()-start);
}
assert(app.selection.objects.length===50000, 'Выделены не все штрихи');
result.selectMs = median(select.slice(1));
await test.idle();
return result;
