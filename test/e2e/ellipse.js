// Окружность и эллипс. Меняем привязку без движения пера и сравниваем предпросмотр с документом.
const {app,test}=window.__phaint;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const up=code=>window.dispatchEvent(new KeyboardEvent('keyup',{code,bubbles:true}));
const pointer=(type,x,y)=>test.pointer(type,x,y,type==='pointerup'?0:.5);
const start=(x,y,u,v)=>{pointer('pointerdown',x,y);pointer('pointermove',u,v);};
const end=(x,y)=>{pointer('pointerup',x,y);return [...app.doc.values()].at(-1);};
const preview=()=>app.tool.object(0,0);
const check=(o,x,y,rx,ry,message)=>{
  const actual=[o.ox,o.oy,o.shape.length,o.shape.height];
  assert([x,y,rx,ry].every((v,i)=>Math.abs(v-actual[i])<.001),message+' — '+actual);
};
app.view.restore({x:app.view.width/app.view.dpr/2,y:app.view.height/app.view.dpr/2,scale:1,rotSteps:0});
test.key('KeyO');
start(253,230,349,290);
const r=Math.hypot(85,50);
check(preview(),264,240,r,r,'радиус меняется плавно от привязанного центра');
await test.sleep(230);
check(preview(),264,240,96,96,'диагональный жест от узла даёт четыре края на сетке');
test.key('AltLeft');
check(preview(),264,240,r,r,'Alt освобождает радиус и сохраняет центр');
up('AltLeft');
check(end(349,290),264,240,96,96,'отпускание Alt возвращает привязку');

test.key('AltLeft');start(603,232,683,271);
check(preview(),603,232,89,89,'с Alt свободны и центр, и радиус');
up('AltLeft');
await test.sleep(230);
check(preview(),603,232,88,88,'верхняя точка попала на y = 144');
check(end(683,271),603,232,88,88,'центр между узлами сохранился');

start(259,555,397,487);test.key('ShiftLeft');
check(end(397,487),264,552,132,60,'Shift привязывает обе полуоси отдельно с шагом в полклетки');
test.key('AltLeft');start(603,544,479,609);up('AltLeft');
check(end(479,609),603,544,123,64,'при свободном центре левый и верхний края на сетке');
up('ShiftLeft');await test.idle();
await test.shot('grid',{x:72,y:96,width:720,height:600});

const state=app.history.state;
start(253,230,253,230);end(253,230);
start(432,216,435,220);end(435,220);
assert(app.history.state===state,'тап и нулевой радиус не создают объектов');
test.key('AltLeft');start(432,216,435,220);
check(end(435,220),432,216,5,5,'Alt позволяет нарисовать окружность радиусом меньше половины клетки');
up('AltLeft');
app.settings.grid.enabled=false;app.settings.snapToGrid=false;
app.view.restore({x:920,y:240,scale:1.75,rotSteps:1});
const a=app.view.toScreen(928,248),b=app.view.toScreen(1021,290);
test.key('AltLeft');start(a.x,a.y,b.x,b.y);
check(end(b.x,b.y),936,240,96,96,'в обратном режиме Alt включает привязку на скрытой повёрнутой сетке');
up('AltLeft');
return {ok:true};
