// На одной сетке рисуем нить с блоком и цепь с резисторами, без переключений привязки между ними.
const {app,test}=window.__phaint;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const up=code=>window.dispatchEvent(new KeyboardEvent('keyup',{code,bubbles:true}));
const drag=(x,y,u,v)=>test.pen([[x,y,.5],[u,v,.5]],1);
const last=()=>[...app.doc.values()].at(-1);
const check=(o,x,y,w,h,label)=>{
  const actual=[o.ox+o.shape.frame.e,o.oy+o.shape.frame.f,o.shape.length,o.shape.height];
  assert([x,y,w,h].every((v,i)=>Math.abs(v-actual[i])<.001),label+' — '+actual);
};
const hover=async(x,y,u,v)=>{
  test.pointer('pointermove',x,y,0,'pen',{buttons:0});await test.frames(2);
  const d=app.view.dpr;
  const [r,g,b,a]=app.live.getContext('2d').getImageData(Math.round(u*d),Math.round(v*d),1,1).data;
  return r>240&&g>180&&b<130&&a>240;
};
app.view.restore({x:app.view.width/app.view.dpr/2,y:app.view.height/app.view.dpr/2,scale:1,rotSteps:0});
test.key('KeyG',{shiftKey:true});
const option=label=>[...app.panels.background.el.querySelectorAll('label')].find(e=>e.textContent===label).querySelector('input');
const sides=option('Привязывать к серединам сторон клеток'),centers=option('Привязывать к центрам клеток');
assert(sides.checked&&!centers.checked,'начальные настройки');
await test.shot('panel');
sides.click();centers.click();await app.flushSettings();
const saved=await app.platform.loadSettings();
assert(saved.snapToCellMidpoints===false&&saved.snapToCellCenters===true&&!app.files.dirty,'обе настройки в профиле, документ чист');
sides.click();centers.click();app.closePanels();app.input.clearModifiers();
app.settings.grid.step=40;app.renderer.invalidateScene();
for(const id of ['line','ellipse','rectangle'])app.settings[id].width=3.6;
const line=async(x,y,u,v)=>{
  test.key('KeyL');await drag(x+2,y-2,u-3,v+2);
  check(last(),x,y,u-x,v-y,'концы линии');
  return last();
};
const box=async(x,y,w=80,h=40)=>{
  test.key('KeyR');await drag(x-2,y+3,x+w+3,y+h-5);
  check(last(),x,y,w,h,'угол и целые размеры');
  return last();
};

await box(160,200);await box(320,200);
const thread=await line(240,220,320,220);
await line(400,220,480,220);
test.key('KeyO');await drag(481,282,538,279);
check(last(),480,280,60,60,'радиус блока полторы клетки');
await box(520,400,40,80);await line(540,280,540,400);
await line(640,320,720,320);
assert(!await hover(722,296,720,300),'L не подсвечивает середину стороны клетки при наведении');
test.key('KeyR');
assert(await hover(722,296,720,300),'жёлтая точка первого угла до касания');
assert(!await hover(722,290,720,300),'за пределами пятой части клетки остаётся узел');
const resistor=await box(720,300);
await line(800,320,880,320);await line(880,200,880,440);
for(const y of [200,440]){
  await line(880,y,960,y);await box(960,y-20);await line(1040,y,1120,y);
}
await line(1120,200,1120,440);await line(1120,320,1200,320);
app.hud.clearToast();await test.idle();
await test.shot('examples',{x:110,y:130,width:1120,height:400});
const data=await app.files.worker.run('native',await app.files.worker.run('svg',app.files.snapshot()));
check(data.objects.find(o=>o.id===resistor.id),720,300,80,40,'смещение осталось в SVG');

app.settings.grid.enabled=false;test.key('KeyX');app.selection.show(thread);
await drag(320,220,458,362);check(app.selection.selected,240,220,220,140,'конец в X на середине без фигуры');
await drag(240,220,479,337);check(app.selection.selected,480,340,-20,20,'начало в X на нижнем краю блока');
app.undo();app.undo();assert(app.selection.selected===thread,'каждая правка отменяется целиком');
app.selection.show(resistor);await drag(736,300,774,342);
check(app.selection.selected,760,340,80,40,'перенос за ближайший угол сохраняет половинный сдвиг');
app.undo();test.key('Escape');

test.key('KeyR');test.pointer('pointerdown',662,400,.5);test.pointer('pointermove',683,482,.5);
check(app.tool.object(0,0),660,400,23,82,'прямоугольник тянется до пера без округления размеров');
await test.sleep(230);
check(app.tool.object(0,0),660,400,40,80,'вертикальный резистор, конец рядом с обычным узлом');
test.key('AltLeft');check(app.tool.object(0,0),660,400,23,82,'Alt после касания освобождает только второй угол');
up('AltLeft');test.pointer('pointerup',683,482,0);
check(last(),660,400,40,80,'после отпускания Alt сохраняется смещение');
test.key('ShiftLeft');await drag(862,560,777,519);up('ShiftLeft');
check(last(),860,560,-80,-80,'квадрат от середины в обратном направлении');

app.settings.snapToCellMidpoints=false;
test.key('KeyO');await drag(482,560,537,562);check(last(),480,560,40,40,'прежний целый радиус');
test.key('KeyA');await drag(477,217,541,283);
check(last(),480,220,60,60,'края блока доступны и при выключенных серединах клеток');
app.settings.snapToCellCenters=true;
assert(!await hover(582,583,580,580),'A не подсвечивает центр клетки при наведении');
test.key('KeyO');assert(await hover(582,583,580,580),'подсказка центра клетки для окружности');
await drag(582,583,601,581);check(last(),580,580,20,20,'окружность в одну клетку');
app.settings.snapToCellMidpoints=true;
await box(700,580);await line(180,580,320,580);
app.settings.snapToGrid=false;
test.key('KeyR');await drag(982,581,1063,622);check(last(),982,581,81,41,'без сетки смещения нет');
test.key('AltLeft');await drag(982,581,1063,622);up('AltLeft');
check(last(),980,580,80,40,'Alt включает обе дополнительные привязки');
return {ok:true};
