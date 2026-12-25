// Длинный изгиб на стыке плиток. Получаем рабочую рамку настоящим чтением документа.
const {app,test}=window.__phaint,{doc,view,files}=app;
const assert=(ok,message)=>{if(!ok)throw Error(message);};
app.settings.grid.enabled=false;
const ox=431.496,oy=388.442;
const raw={kind:'stroke',id:1,z:1,brush:'round',ox,oy,color:'#000000',
  pts:Float32Array.of(0,1200,2,0,0,2,1200,0,2),
  bbox:{minX:ox-150,minY:oy-150,maxX:ox+1250,maxY:oy+1250}};
const file=await files.worker.run('phaint',{...files.snapshot(),objects:[raw]});
const [stroke]=(await files.worker.run('open-phaint',file.bytes)).objects;
const ctx=document.querySelector('#scene').getContext('2d');
const pixels=()=>new Uint32Array(ctx.getImageData(0,0,view.width,view.height).data.buffer);
view.restore({x:ox,y:oy+300,scale:1/view.dpr,rotSteps:1});
// Эталон с заведомым запасом заставляет соседние плитки нарисовать весь изгиб.
doc.replace([raw]);await test.idle();
const reference=pixels();
doc.replace([stroke]);await test.idle();await test.shot('bent');
const lost=pixels().reduce((n,p,i)=>n+Number(p!==reference[i]),0);
assert(!lost,`На повороте 22,5° пропали пиксели изгиба (${lost})`);
app.selectTool('select',false);
const selection=app.selection;
const click=(x,y)=>{
  const p=view.toScreen(ox+x,oy+y);
  test.pointer('pointerdown',p.x,p.y,.5,'mouse');
  test.pointer('pointerup',p.x,p.y,0,'mouse');
};
click(-85,60);
assert(!selection.selected,'Клик по пустому месту в новой рамке выделил штрих');
click(-87,320);
assert(selection.selected===stroke,'Не выбирается выступающая дуга');
test.key('ArrowRight');window.dispatchEvent(new KeyboardEvent('keyup',{code:'ArrowRight'}));
const moved=selection.selected;
assert(moved.ox>ox&&Math.abs(moved.bbox.minX-stroke.bbox.minX-(moved.ox-ox))<1e-6,'Сдвиг нарушил границы дуги');
app.undo();await test.idle();
assert(pixels().every((p,i)=>p===reference[i]),'Отмена переноса потеряла часть линии');
selection.show(null);
view.restore({x:ox+550,y:oy+550,scale:.4,rotSteps:0});
const enclose=async margin=>{
  const a=view.toScreen(ox-margin,oy-margin),b=view.toScreen(ox+1220,oy+1220);
  await test.pen([[a.x,a.y,.5],[b.x,b.y,.5]],1);
};
await enclose(30);
assert(!selection.selected,'Прежняя рамка отсекает дугу и не должна выбирать весь штрих');
await enclose(100);
assert(selection.selected===stroke,'Рамка с дугой должна выбрать штрих целиком');
await test.idle();await test.shot('selected');
app.setLinePattern('dots');
assert(selection.selected.bbox.minX>ox-3,'У точек осталась рамка сплошной линии');
app.setLinePattern('solid');
assert(selection.selected.bbox.minX===stroke.bbox.minX,'Не восстановилась рамка сплошной линии');
return {ok:true,lost};
