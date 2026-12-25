// Общий план. Задерживаем настоящий ответ Worker, пока меняется очередь одной из плиток.
const {app,test,generate}=window.__phaint, {doc,view,renderer}=app;
const assert=(ok,message)=>{if(!ok)throw Error(message);};
const ctx=document.querySelector('#scene').getContext('2d');
const pixels=()=>new Uint32Array(ctx.getImageData(0,0,view.width,view.height).data.buffer);
const NativeWorker=window.Worker;
let hold=null,answers=0;
window.Worker=class extends NativeWorker {
  constructor(url,...args){
    super(url,...args);
    if(!String(url).endsWith('tile-worker.js'))return;
    this.addEventListener('message',event=>{
      answers++;
      if(!hold)return;
      event.stopImmediatePropagation();
      const resume=hold;hold=null;
      resume({worker:this,bitmap:event.data,deliver:()=>this.dispatchEvent(new MessageEvent('message',{data:event.data}))});
    },true);
  }
};
async function delayed(objects){
  const gate=Promise.withResolvers();
  hold=gate.resolve;doc.replace(objects);
  const response=await Promise.race([gate.promise,test.sleep(10000)]);
  assert(response?.bitmap instanceof ImageBitmap,'не получена плотная плитка из Worker');
  assert(!renderer.idle,'пока не получена плитка, холст не готов');
  return response;
}

try{
  app.settings.grid.enabled=false;
  const overview={x:0,y:0,scale:.05,rotSteps:0},detail={...overview,scale:1};
  view.restore(overview);
  generate(18000);app.history.clear();
  // Четыре плотные плитки вокруг нуля при DPR 1 и 2.
  const objects=[...doc.values()].map((o,i)=>({...o,...(i%1000===0?{opacity:.4}:{}),ox:o.ox-1870,oy:o.oy-4600,bbox:{
    minX:o.bbox.minX-1870,minY:o.bbox.minY-4600,maxX:o.bbox.maxX-1870,maxY:o.bbox.maxY-4600}}));
  const pending=await delayed(objects);
  // Точка на стыке обязана попасть и в ещё занятую плитку.
  const dot={kind:'stroke',id:doc.nextId(),z:doc.topZ(),ox:0,oy:0,color:'#e21766',brush:'round',
    pts:Float32Array.of(0,0,160),bbox:{minX:-100,minY:-100,maxX:100,maxY:100}};
  doc.apply([dot],[]);pending.deliver();await test.idle();
  const result=pixels();
  await test.shot('overview');

  // Возврат к неизменному общему плану обходится без повторной отрисовки.
  const count=answers;
  view.restore(detail);await test.idle();
  view.restore(overview);await test.idle();
  assert(count===answers && pixels().every((p,i)=>p===result[i]),'не переиспользованы точные плитки общего плана');
  view.restore(detail);await test.idle();
  doc.apply([{...dot,color:'#00ff00'}],[dot]);await test.idle();
  view.restore(overview);await test.idle();
  assert(ctx.getImageData(view.tx,view.ty,1,1).data[1]===255 && answers>count,'после изменения рисунка остались старые пиксели');

  // Соседние плитки могут иметь разные способы отрисовки. Обводка на краю
  // локальной обрезки должна быть одинаковой до сдвига и после его отмены.
  view.restore({...detail,scale:.25,rotSteps:4});
  const cut=objects.map((o,i)=>i%109?o:{...o,clip:[{x:1,y:4},{x:30,y:3},{x:29,y:24},{x:0,y:24}]});
  doc.replace(cut);await test.idle();
  const before=pixels();
  app.selectTool('select',false);
  app.selection.showObjects(cut.filter(o=>o.id%2===0));
  test.key('ArrowRight');window.dispatchEvent(new KeyboardEvent('keyup',{code:'ArrowRight'}));
  await test.idle();app.undo();await test.idle();
  assert(pixels().every((p,i)=>p===before[i]),'после отмены изменились края обрезанных штрихов');
  app.selectTool('pen',false);app.history.clear();
  view.restore(overview);
  const stale=await delayed(objects);
  doc.replace([]);await test.idle();
  stale.deliver();await test.idle();stale.bitmap.close();
  assert(pixels().every(p=>p===0xffffffff),'после очистки вернулась старая плитка');

  const withDot=[...objects,dot], failed=await delayed(withDot);
  failed.bitmap.close();
  failed.worker.dispatchEvent(new ErrorEvent('error',{cancelable:true,message:'Сбой отрисовки'}));
  await test.idle();
  const fallback=pixels();
  window.Worker=undefined;
  doc.replace(withDot);await test.idle();
  const reference=pixels();
  assert(ctx.getImageData(view.tx,view.ty,1,1).data[0]===226,'эталон должен содержать точку на стыке');
  assert(reference.every((p,i)=>p===result[i]),'параллельная отрисовка с новым штрихом отличается от полной');
  assert(reference.every((p,i)=>p===fallback[i]),'после ошибки Worker не восстановлен точный кадр');

  // Скругление длинного угла заходит в плитку (0,0), хотя три отсчёта лежат за её краем.
  const ox=431.496,oy=388.442;
  view.restore({x:ox,y:oy,scale:1/view.dpr,rotSteps:1});
  doc.replace([{...dot,ox,oy,pts:Float32Array.of(0,1200,2,0,0,2,1200,0,2),color:'#000',
    bbox:{minX:ox-2.2,minY:oy-2.2,maxX:ox+1202.2,maxY:oy+1202.2}}]);
  await test.idle();
  const corner=ctx.getImageData(view.tx+320,view.ty+480,120,32).data;
  assert(corner.some((v,i)=>i%4===0&&v<180),'потеряна дуга на повёрнутом холсте');
  return {ok:true,objects:withDot.length};
}finally{window.Worker=NativeWorker;}
