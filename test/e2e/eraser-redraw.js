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
return {ok:true};
