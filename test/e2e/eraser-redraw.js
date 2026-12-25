// Ластик вдоль длинной линии. На следующем кадре виден нижний слой, даже если
// очередь пока не успела перестроить плитки по всей длине удалённого объекта.
const {app,test} = window.__phaint;
const assert = (ok,message) => { if (!ok) throw new Error(message); };
const {view} = app, tiles = app.renderer.tiles, dpr = view.dpr;
view.restore({x:view.width/dpr/2,y:view.height/dpr/2,scale:1,rotSteps:0});
const scene = document.querySelector('#scene'), ctx = scene.getContext('2d');
const rgb = (x,y) => [...ctx.getImageData(x*dpr,y*dpr,1,1).data].slice(0,3).join(',');
const y = 170, paper = '249,230,173', ink = '49,92,168';
const bounds = {minX:0,minY:100,maxX:1220,maxY:250};
app.doc.replace([{kind:'vector',id:1,z:1,ox:0,oy:0,matrix:{a:1,b:0,c:0,d:1,e:0,f:0},
  d:'M0 100H1220V250H0Z',fill:'#f9e6ad',stroke:'none',strokeWidth:0,fillRule:'nonzero',
  linecap:'round',linejoin:'round',opacity:1,bounds,bbox:bounds}]);
app.selectTool('marker',false);
app.settings.marker.width=12;app.chooseColor('#40a858');
await test.pen([[80,y,.5],[150,y+40,.5],[238,y+40,.5],[480,y+40,.5]],1);
const marker = [...app.doc.values()].at(-1);
app.selectTool('pen',false);
Object.assign(app.settings.pen,{width:6,pressure:0,taper:0,smoothing:0,speed:0});
app.chooseColor('#315ca8');
await test.pen([[60,y,.5],[1180,y,.5]],1);
app.selectTool('eraser',false);
Object.assign(app.settings.eraser,{width:34,original:false});
app.history.clear();
await test.idle();
const originals = [...app.doc.values()];
const beforeMixed = rgb(200,y+35);
assert(rgb(98,y)===ink && rgb(235,y+40)!==paper,'исходные слои');

// Даже когда в кадр помещается единственная порция работы, удалённая длинная
// линия не должна занимать очередь раньше, чем появится след рядом с пером.
const work = tiles.work;
tiles.work = function(v,_budget,prefetch){return work.call(this,v,0,prefetch);};
test.pointer('pointerdown',80,y,.5);
for(let x=87;x<=206;x+=7){
  test.pointer('pointermove',x-3,y,.5);
  test.pointer('pointermove',x,y,.5);
  await test.frames(1);
  assert(rgb(x+12,y)===paper,'стёртая линия осталась видимой под ластиком при x='+x);
  assert(rgb(x+25,y)===ink,'пропал ещё не стёртый участок');
}
await test.shot('during');
test.pointer('pointerup',206,y,0);
tiles.work=work;
await test.idle();
assert(!app.doc.get(marker.id) && rgb(235,y+40)===paper && rgb(450,y+40)===paper,
  'весь маркер должен исчезнуть, включая части вне следа и в соседней плитке');
const erased = ctx.getImageData(0,0,scene.width,scene.height).data;
tiles.onChange({added:[],removed:[],top:false,reset:true});
app.renderer.invalidateScene();await test.idle();
const rebuilt = ctx.getImageData(0,0,scene.width,scene.height).data;
assert(erased.every((v,i)=>v===rebuilt[i]),'итог ластика отличается от полной перерисовки');

test.key('KeyZ');await test.idle();
const restored = () => app.doc.size===originals.length && originals.every(o=>app.doc.get(o.id)===o);
assert(restored() && !app.history.canUndo && rgb(98,y)===ink,'одна отмена возвращает все слои');
app.settings.eraser.original=true;
test.pointer('pointerdown',160,y,.5);
test.pointer('pointermove',200,y+35,.5);
test.key('Escape');test.pointer('pointerup',200,y+35,0);
await test.idle();
assert(restored() && app.history.canRedo && rgb(200,y+35)===beforeMixed,'Esc при смешанном стирании должен вернуть рисунок и Redo');
test.key('KeyY');await test.idle();
assert(rgb(98,y)===paper && rgb(235,y+40)===paper,'Redo снова стирает линию и весь маркер');

// Длинная маска на повёрнутой подложке пересекает несколько плиток.
// Сравниваем с прежней отрисовкой всех капсул, включая полупрозрачные края.
const rotated={...originals[0],native:true,oy:250,matrix:{a:0,b:-1,c:1,d:0,e:0,f:0},
  bounds:{minX:0,minY:0,maxX:150,maxY:1220},d:'M0 0H150V1220H0Z'};
app.doc.replace([rotated]);app.history.clear();await test.idle();
const samples=Array.from({length:2177},(_,t)=>({x:90+7*t/16,y:170+20*Math.sin(t/48),pressure:.5,t}));
app.tool.begin(samples[0]);
for(let i=1;i<samples.length;i+=64){
  app.tool.move(samples.slice(i,i+64),[]);await test.idle();
}
app.tool.end();await test.idle();
const masked=app.doc.get(rotated.id);
assert(masked.erasures?.length===samples.length&&masked.erasures.sections?.length===1
  &&masked.erasures.blocks.length,'длинный проход заполнил секцию и продолжился в следующей');
const pixels=()=>ctx.getImageData(0,0,scene.width,scene.height).data;
const blocked=pixels();
app.undo();await test.idle();assert(app.doc.get(rotated.id)===rotated&&!app.history.canUndo,'длинная маска отменяется целиком');
app.redo();await test.idle();assert(app.doc.get(rotated.id)===masked,'Redo восстанавливает маску');
const redone=pixels();
app.selectTool('select',false);
const click=(x,y)=>{test.pointer('pointerdown',x,y,.5);test.pointer('pointerup',x,y,0);};
click(samples[96].x,samples[96].y);assert(!app.selection.selected,'внутри выреза картинка не выбирается');
click(samples[96].x,225);assert(app.selection.selected===masked,'соседний участок подложки доступен в X');
app.selectTool('eraser',false);
const erasures=samples.map((sample,i)=>{
  const prev=samples[Math.max(0,i-1)],p=view.toWorld(prev.x,prev.y),q=view.toWorld(sample.x,sample.y);
  return [p.x,p.y,q.x,q.y,17,0,1,-1,0,250,0];
});
// У полупрозрачных краёв Canvas округляет координаты относительно начала
// участка. Для обеих масок повторяем один и тот же порядок частичных обновлений.
app.doc.replace([rotated]);app.history.clear();await test.idle();
const group={};
for(let i=0;i<erasures.length;i++){
  const next={...rotated,erasures:erasures.slice(0,i+1)};
  app.history.commit({added:[next],removed:[app.doc.get(rotated.id)]},group);
  if(i&&i%64===0)await test.idle();
}
app.history.endGroup(group);await test.idle();
assert(pixels().every((v,i)=>v===blocked[i]),'блоки и полный массив дают одинаковые пиксели');
app.undo();await test.idle();app.redo();await test.idle();
assert(pixels().every((v,i)=>v===redone[i]),'восстановление совпадает с прежним до каждого пикселя');

// Плотная плитка рисуется порциями. Собираем сцену только когда изменяется видимый слой.
const dense=new app.doc.constructor(),small=new view.constructor();
dense.replace(Array.from({length:64},(_,i)=>({...originals[0],id:i+1,z:i+1})));
small.setSize(256,256,1);
const cache=new tiles.constructor(dense,app.settings.grid);
dense.onChange(change=>cache.onChange(change));
cache.switchLevel(small);
const batch=()=>cache.work(small,0,false);
const finish=()=>cache.work(small,Infinity,false)&&cache.visibleReady;
assert(batch()&&cache.pending&&finish(),'без готовой плитки видна каждая порция');
dense.apply([],[dense.get(1)]);
assert(!batch()&&cache.pending&&finish(),'пока видна прежняя плитка, промежуточный слой скрыт');
small.zoomAt(0,0,2);
cache.switchLevel(small);
assert(!batch()&&cache.pending&&finish(),'при смене уровня ждём готовую плитку');
return {ok:true};
