// Нажим Wacom сохраняется, даже если после Screenshot Chromium пометил перо как mouse.
const {app,test}=window.__phaint;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const live=document.getElementById('live');
app.selectTool('pen');
Object.assign(app.settings.pen,{width:8,pressure:.9,curve:0,smoothing:0,taper:0,speed:0});
app.settings.grid.enabled=false;
const pressure=[.1,.15,.3,.6,.9,.4,.15,.4,.8,.95];
function event(type,kind,x,y,p,t){
  const e=new PointerEvent(type,{pointerId:5,pointerType:kind,clientX:x,clientY:y,
    pressure:p,button:type==='pointermove'?-1:0,buttons:type==='pointerup'?0:1,
    bubbles:true,cancelable:true,isPrimary:true});
  Object.defineProperty(e,'timeStamp',{value:t});
  return e;
}
async function stroke(kind,y,coalesced=false,values=pressure){
  live.dispatchEvent(event('pointerdown',kind,120,y,values[0],1000));
  const moves=values.slice(1).map((p,i)=>event('pointermove',kind,160+i*40,y,p,1010+i*10));
  if(coalesced){
    const last=moves.at(-1);
    Object.defineProperty(last,'getCoalescedEvents',{value:()=>moves});
    live.dispatchEvent(last);
  }else for(const e of moves)live.dispatchEvent(e);
  // Отрыв в новой точке проверяет, что хвост использует последний нажим, а не 0/0.5.
  live.dispatchEvent(event('pointerup',kind,520,y,0,1100));
  await test.idle();
  return [...app.doc.values()].at(-1);
}
const pen=await stroke('pen',180);
window.dispatchEvent(new Event('blur'));
const mislabeled=await stroke('mouse',270);
const coalesced=await stroke('mouse',360,true);
const mouse=await stroke('mouse',450,false,pressure.map(()=>.5));
const same=(a,b)=>a.pts.length===b.pts.length&&a.pts.every((v,i)=>Math.abs(v-b.pts[i])<1e-5);
assert(same(pen,mislabeled),'Перо, помеченное mouse, потеряло нажим или толщину хвоста');
assert(same(pen,coalesced),'Потерян нажим промежуточных отсчётов mouse');
const widths=o=>Array.from(o.pts).filter((_,i)=>i%3===2);
const w=widths(mislabeled);
assert(Math.max(...w)>Math.min(...w)*4,'Штрих с переменным нажимом стал одинаковой толщины');
assert(widths(mouse).every(w=>Math.abs(w-8)<1e-5),'Обычная мышь изменила постоянную толщину');
assert(mislabeled.pts.at(-1)>12&&mislabeled.ox+mislabeled.pts.at(-3)===520,'Отрыв потерял сильный нажим или последнюю точку');
test.key('KeyZ');assert(app.doc.size===3,'Отмена обычной мыши не сохранила остальные штрихи');
test.key('KeyY');assert(app.doc.size===4&&same(mouse,[...app.doc.values()].at(-1)),'Повтор изменил штрих');
await test.idle();await test.shot('pressure');

// Короткий выход из нижней дуги цифры. Сглаженная ось отстаёт от кончика,
// пока нажим убывает. Проверяем записанный след и вид при сильном увеличении.
app.view.restore({x:app.view.width/(2*app.view.dpr),y:app.view.height/(2*app.view.dpr),scale:1,rotSteps:0});
Object.assign(app.settings.pen,{width:4.325,pressure:7.05/8.65,curve:.6,smoothing:.39,taper:0,speed:0});
app.settings.input.predict=false;
const tail=[[0,0,.7],[5,-1,.74],[10,-1,.76],[13,-1,.7],[15,-1,.62],[17,-1,.32]];
tail.forEach(([x,y,p],i)=>live.dispatchEvent(event(i?'pointermove':'pointerdown','pen',600+x,540+y,p,2000+16*i)));
await test.frames(2);
const preview=app.tool.builder.previewPoints();
live.dispatchEvent(event('pointerup','pen',617,539,0,2100));
await test.idle();
const end=[...app.doc.values()].at(-1);
assert(same(end,{pts:preview}),'При отрыве изменился кончик штриха');
assert(end.pts.at(-3)===17&&end.pts.at(-2)===-1,'Укорочен последний участок');
assert(end.pts.at(-4)>end.pts.at(-1),'В конце штриха повторился последний нажим');
const svg=await app.files.worker.run('svg',app.files.snapshot());
const restored=await app.files.worker.run('native',svg);
assert(same(end,restored.objects.find(o=>o.id===end.id)),'При сохранении изменилось сужение штриха');
app.view.restore({x:608.5,y:539.5,scale:20,rotSteps:0});
await test.idle();
await test.shot('tip',{x:Math.round(app.view.width/app.view.dpr/2)-240,y:Math.round(app.view.height/app.view.dpr/2)-85,width:480,height:170});
return {ok:true,objects:app.doc.size,pressureWidth:[Math.min(...w),Math.max(...w)],mouseWidth:widths(mouse)[0],tip:widths(end).slice(-2)};
