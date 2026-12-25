// Сравнение готовых приложений через --run=test/e2e/large-drawing.js.
// Засекаем первый сдвиг сразу после Cmd+A и общий план без предварительного щипка.
const {app, test, generate} = window.__phaint;
const {view, doc, history} = app;
const detail = {x:1200, y:1000, scale:1, rotSteps:0};
const overview = {x:1870, y:12720, scale:.05, rotSteps:0};
const result = {};
const timed = async (name, change) => {
  const start = performance.now();
  change();
  const sync = performance.now()-start;
  await test.idle();
  result[name] = {syncMs:+sync.toFixed(1), totalMs:Math.round(performance.now()-start)};
};

// Проверка пикселей вне замера, без курсора, рамки и всплывающих подсказок.
const ctx = document.querySelector('#scene').getContext('2d');
const digest = async () => {
  const pixels = ctx.getImageData(0,0,view.width,view.height).data;
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',pixels));
  return Array.from(hash, x=>x.toString(16).padStart(2,'0')).join('');
};

view.restore(detail);
generate(50000);
await test.idle();
const original = await digest();
const objects = [...doc.values()];
await timed('select',()=>test.key('KeyA',{metaKey:true}));
if(app.selection.objects.length!==objects.length)throw Error('Выбраны не все штрихи');
await timed('move',()=>{
  test.key('ArrowRight');
  window.dispatchEvent(new KeyboardEvent('keyup',{code:'ArrowRight',bubbles:true}));
});
result.move.hash = await digest();
if(result.move.hash===original)throw Error('Картинка после сдвига не изменилась');
await test.shot('moved');
await timed('undo',()=>test.key('KeyZ',{metaKey:true}));
if(!objects.every(o=>doc.get(o.id)===o) || await digest()!==original)throw Error('Отмена сдвига');

// Сброс освобождает плитки и потоки переноса. Остаётся тот же рисунок.
app.selectTool('pen',false);
history.clear();doc.replace(objects);await test.idle();
await timed('overview',()=>view.restore(overview));
result.overview.hash = await digest();
await test.shot('overview');
view.restore(detail);await test.idle();
await timed('return',()=>view.restore(overview));
if(await digest()!==result.overview.hash)throw Error('Общий план изменился при возврате');
return result;
