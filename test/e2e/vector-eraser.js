// Гибридный ластик: временная маска, вычитание в Worker, отмена и запись без маски.
const {app,test}=window.__phaint,native=window.phaintNative;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const {doc,view,history}=app;
view.restore({x:view.width/view.dpr/2,y:view.height/view.dpr/2,scale:1,rotSteps:0});
app.settings.grid.enabled=false;
const rect=(id,x,y,w,h,fill='#315ca8')=>{
  const bounds={minX:x,minY:y,maxX:x+w,maxY:y+h};
  return {kind:'vector',id,z:id,ox:0,oy:0,matrix:{a:1,b:0,c:0,d:1,e:0,f:0},
    d:`M${x} ${y}h${w}v${h}h-${w}Z`,fill,stroke:'none',strokeWidth:0,fillRule:'nonzero',
    linecap:'round',linejoin:'round',opacity:1,bounds,bbox:bounds};
};
const bar=rect(1,180,210,630,58);
const covered=rect(2,395,292,10,14,'#c9514e');
const ring={...rect(3,240,380,320,160,'#40a858'),d:'M240 380H560V540H240Z M285 420H515V500H285Z',fillRule:'evenodd'};
doc.replace([bar,covered,ring]);history.clear();
app.selectTool('eraser',false);
Object.assign(app.settings.eraser,{original:true,width:36});
const point=(type,x,y)=>test.pointer('pointer'+type,x,y,type==='up'?0:.5);
const drag=(x,y1,y2)=>{point('down',x,y1);point('move',x,y2);point('up',x,y2);};
const ctx=document.querySelector('#scene').getContext('2d');
const white=(x,y)=>ctx.getImageData(x*view.dpr,y*view.dpr,1,1).data[0]===255;
await test.idle();
point('down',400,175);point('move',400,330);
assert(doc.get(1).erasures?.length&&doc.get(2).erasures?.length,'во время жеста работают маски');
await test.frames(2);assert(white(400,230)&&white(400,300),'видимый отклик до отрыва');
test.key('Escape');point('up',400,330);await test.idle();
assert(doc.get(1)===bar&&doc.get(2)===covered&&!history.canUndo&&!app.vectorEraser.pending,'Esc без фонового задания');
await native.testFiles('choices',{choices:{saves:['контуры.svg']}});
drag(400,175,330);
assert(app.vectorEraser.pending,'отрыв запустил Worker');
assert(await app.files.save(true),'сохранение сразу после отрыва');
const text=await native.testFiles('read',{name:'контуры.svg'});
assert(!text.includes('<mask')&&!doc.get(2)&&doc.size===2,'удалённый объект не записан и не остался в документе');
const cut=doc.get(1);
assert(cut.d!==bar.d&&!cut.erasures&&doc.get(3)===ring,'на холсте вырезан контур');
const saved=await app.files.worker.run('native',text);
assert(saved.objects.length===2&&saved.objects.find(o=>o.id===1).d===cut.d,'в SVG сохранена новая геометрия');
await test.idle();
assert(!white(250,230)&&white(400,230)&&!white(450,230)&&white(400,300),'итоговые пиксели');
app.undo();assert(doc.get(1)===bar&&doc.get(2)===covered&&!history.canUndo,'одна отмена возвращает оба объекта');
const state=history.state;
drag(400,455,465);await test.idle();
assert(doc.get(3)===ring&&history.state===state&&history.canRedo,'пустой проход внутри буквы сохраняет Redo');
app.redo();assert(doc.get(1)===cut&&!doc.get(2)&&!app.files.dirty,'Redo без масок и лишней правки');
drag(630,165,310);drag(730,165,310);
app.undo();await test.idle();
assert(!doc.get(1).erasures&&white(630,230)&&!white(730,230),'отмена второго прохода во время расчёта');
app.redo();await test.idle();
assert(!doc.get(1).erasures&&white(630,230)&&white(730,230),'повтор двух быстрых проходов');
app.undo();app.undo();assert(doc.get(1)===cut,'две отмены возвращают первый результат');
drag(256,340,570);await test.idle();
assert(doc.get(3).bbox.minX===274&&white(261,418)&&!white(350,392)&&white(400,460),'рамка после обрезки и отверстие');
await test.shot('cut');
// Команда копирования приходит раньше ответа Worker. Последующая перекраска
// относится к холсту; в буфер попадает уже вырезанный контур прежнего цвета.
drag(680,170,290);app.selectTool('select',false);app.selection.show(doc.get(1));
const copying=app.clipboard.copy();app.chooseColor('#c9514e');
await copying;await test.idle();
const clipboard=await native.testClipboard();
const copy=await app.files.worker.run('native',clipboard.svg);
assert(copy.objects[0].fill===bar.fill&&!copy.objects[0].erasures&&copy.objects[0].d===doc.get(1).d,'снимок буфера с вырезанием');
assert(doc.get(1).fill==='#c9514e'&&!doc.get(1).erasures,'запоздалый результат не отменил новый цвет');
app.undo();assert(doc.get(1).fill===bar.fill&&!doc.get(1).erasures,'Undo цвета сохраняет вырез');
app.undo();assert(doc.get(1)===cut,'отдельная отмена выреза');
// Отказ фонового расчёта не возвращает стёртую краску и не мешает отмене.
app.selectTool('eraser',false);
const worker=app.vectorEraser.worker,run=worker.run;
worker.run=async()=>{throw Error('test unavailable');};
try{drag(660,180,300);await test.idle();}finally{worker.run=run;}
assert(doc.get(1).erasures?.length&&white(660,230),'при ошибке осталась рабочая маска');
app.undo();assert(doc.get(1)===cut,'отмена после ошибки');
doc.replace([covered]);history.clear();
drag(400,270,330);drag(400,270,330);await test.idle();
assert(!doc.size,'повторный проход по уже стёртому объекту оставил пустой лист');
app.undo();assert(doc.get(2)===covered&&!history.canUndo,'повторный проход не оставил пустой отмены');
return {ok:true,bytes:text.length};
