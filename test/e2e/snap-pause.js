// При движении от середины клетки линия не перескакивает на соседние ряды сетки.
const {app,test}=window.__phaint;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const down=(x,y)=>test.pointer('pointerdown',x,y,.5);
const move=(x,y,p=.5)=>test.pointer('pointermove',x,y,p);
const lift=(x,y)=>test.pointer('pointerup',x,y,0);
const preview=()=>app.tool.object(0,0);
const last=()=>[...app.doc.values()].at(-1);
const ends=(o,x,y,u,v)=>Math.hypot(o.ox-x,o.oy-y,o.ox+o.pts.at(-3)-u,o.oy+o.pts.at(-2)-v)<.001;
const crop={x:120,y:120,width:600,height:240};
app.view.restore({x:app.view.width/app.view.dpr/2,y:app.view.height/app.view.dpr/2,scale:1,rotSteps:0});
app.settings.grid.step=40;app.renderer.invalidateScene();
test.key('KeyL');app.hud.clearToast();await test.idle();
const state=app.history.state;
down(162,181);
for(let x=175;x<=415;x+=8){
  move(x,180);
  assert(ends(preview(),160,180,x,180)&&!app.tool.snapGuide,'при движении прямая горизонтальна и доходит до пера');
  await test.frames(1);
}
move(458,181);await test.sleep(120);
assert(ends(preview(),160,180,458,181),'короткой паузы недостаточно');
move(477,183);await test.sleep(110);
assert(ends(preview(),160,180,477,183),'дальнейшее движение начинает отсчёт заново');
move(477,183,.8);move(477.5,183.5,.4);await test.sleep(130);
assert(ends(preview(),160,180,480,180)&&app.tool.snapGuide?.x===480,'дрожание и нажим не мешают привязке');
assert(app.doc.size===0&&app.history.state===state,'пауза меняет только предпросмотр');
await test.shot('pause',crop);
move(493,182);
assert(ends(preview(),160,180,493,182)&&!app.tool.snapGuide,'после паузы линия сразу вновь следует за пером');
lift(558,181);
assert(ends(last(),160,180,560,180),'быстрый отрыв привязывает последнюю координату');
app.undo();assert(!app.doc.size&&app.history.state===state,'одна отмена за весь жест');app.redo();

test.key('KeyR');app.hud.clearToast();down(161,238);move(347,294);
assert(preview().shape.length===187&&preview().shape.height===54,'прямоугольник под пером');
await test.shot('motion',crop);
await test.sleep(230);
assert(preview().shape.length===200&&preview().shape.height===40,'размер целыми клетками после остановки');
await test.shot('settled',crop);
move(394,304);lift(401,318);
assert(last().shape.length===240&&last().shape.height===80,'отрыв после продолжения жеста округляет обе стороны');
down(432,242);move(550,278);test.key('Escape');lift(550,278);
await test.sleep(240);
assert(!app.tool.pending&&app.doc.size===2&&!app.tool.snapGuide,'после Esc отложенная привязка не возвращается');

test.key('KeyL');down(480,240);move(561,319);
test.pointer('pointermove',750,334,0,'pen',{buttons:0});
assert(ends(last(),480,240,560,320),'при потере контакта привязывается последняя точка под нажимом');
down(480,240);move(595,301);test.key('KeyO');
assert(ends(last(),480,240,600,300),'смена инструмента до паузы завершает фигуру с привязкой');
app.settings.snapToGrid=false;down(503,247);move(555,247);await test.sleep(230);
assert(preview().ox===503&&preview().shape.length===52,'выключенная привязка не включается после паузы');
lift(555,247);await test.idle();
return {ok:true};
