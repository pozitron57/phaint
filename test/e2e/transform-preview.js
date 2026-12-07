// Сравниваем каждый кадр жеста X с исходным рисунком в координатах пера.
const {app,test}=window.__phaint,native=window.phaintNative;
const assert=(value,message)=>{if(!value)throw new Error(message);};
const canvas=document.querySelector('#scene'),ctx=canvas.getContext('2d'),d=app.view.dpr;
const pixels=()=>ctx.getImageData(0,0,canvas.width,canvas.height).data;
const pixel=(data,x,y)=>4*(Math.floor(y*d)*canvas.width+Math.floor(x*d));
const pointer=(type,p,mods={})=>test.pointer(type,p.x,p.y,type==='pointerup'?0:.5,'pen',mods);
const near=(a,i,b,j,tolerance)=>[0,1,2].every(c=>Math.abs(a[i+c]-b[j+c])<=tolerance);
const uniform=(data,i,x,y)=>[-2,0,2].every(dx=>[-2,0,2].every(dy=>near(data,i,data,pixel(data,x+dx,y+dy),1)));

async function transform(label,mode){
  app.selectTool('select',false);app.selection.selectAll();await test.idle();
  const before=pixels(),originals=[...app.selection.objects],state=app.history.state;
  const box=app.selection.screenBox(),w=box.maxX-box.minX,h=box.maxY-box.minY;
  const handles=app.selection.handles(),center=handles.find(v=>v.name==='pivot').anchor;
  const handle=mode==='move'?{x:box.minX+w*.39,y:box.minY+h*.45}:handles.find(v=>mode==='resize'?v.corner===2:v.name==='rotate').point;
  // Прямое преобразование ведёт перо, обратное ищет исходный цвет каждого экранного пикселя.
  const pose=(sx=1,sy=1,angle=0,dx=0,dy=0,anchor=center,mods={})=>{
    const co=Math.cos(angle),si=Math.sin(angle);
    return {mods,at:(p,inverse=false)=>{
      const x=p.x-anchor.x-(inverse?dx:0),y=p.y-anchor.y-(inverse?dy:0);
      return inverse?{x:anchor.x+(x*co+y*si)/sx,y:anchor.y+(y*co-x*si)/sy}:
        {x:anchor.x+dx+sx*x*co-sy*y*si,y:anchor.y+dy+sx*x*si+sy*y*co};
    }};
  };
  const moves=mode==='rotate'?[.38,-.64,1.2,-1.1,.65].map(a=>pose(1,1,a)):
    mode==='move'?[[.18,-.14],[-.31,.2],[.1,.35],[-.25,-.19],[.16,.14]].map(([x,y])=>pose(1,1,0,x*w,y*h)):
    [pose(.62,.62,0,0,0,handles.find(v=>v.corner===0).point),
      pose(1.22,1.22,0,0,0,center,{ctrlKey:true}),pose(-.74,1.08,0,0,0,center,{ctrlKey:true,shiftKey:true}),
      pose(.68,-.86,0,0,0,center,{ctrlKey:true,shiftKey:true}),pose(.83,.7,0,0,0,center,{ctrlKey:true,shiftKey:true})];
  const check=position=>{
    const after=pixels();let bad=0,checked=0;
    for(let y=8;y<canvas.height/d-8;y+=13)for(let x=8;x<canvas.width/d-8;x+=13){
      const p=position.at({x,y},true);
      if(p.x<4||p.y<4||p.x>canvas.width/d-4||p.y>canvas.height/d-4)continue;
      const i=pixel(before,p.x,p.y);
      if(!uniform(before,i,p.x,p.y))continue;
      checked++;if(!near(before,i,after,pixel(after,x,y),3))bad++;
    }
    assert(checked>600&&bad/checked<.005,label+' '+mode+' — неверных пикселей '+bad+' из '+checked);
  };
  pointer('pointerdown',handle);
  for(const position of moves){
    pointer('pointermove',position.at(handle),position.mods);await test.frames();check(position);
  }
  await test.shot(label+'-'+mode);
  const last=moves.at(-1);pointer('pointerup',last.at(handle),last.mods);
  await test.frames();check(last);await test.idle();check(last);
  const final=[...app.selection.objects];
  assert(final.every((o,i)=>o!==originals[i])&&app.history.state!==state,'жест применён ко всем объектам');
  app.undo();await test.idle();check(pose());
  assert(originals.every(o=>app.doc.get(o.id)===o)&&app.history.state===state,'одна отмена возвращает исходное положение');
  const again=moves[0];pointer('pointerdown',handle);pointer('pointermove',again.at(handle),again.mods);await test.frames();check(again);
  test.key('Escape');pointer('pointerup',again.at(handle),again.mods);await test.frames();check(pose());await test.idle();
  assert(app.history.canRedo,'Esc сохраняет прежний повтор');
  app.redo();assert(final.every(o=>app.doc.get(o.id)===o),'повтор восстанавливает точные объекты');
  app.undo();await test.idle();
  if(mode==='move'){
    app.selection.showObjects(originals);
    const first=moves[0].at(handle),second=moves[1].at(handle);
    pointer('pointerdown',handle);pointer('pointermove',first);pointer('pointerup',first);
    pointer('pointerdown',first);pointer('pointermove',second);await test.frames();check(moves[1]);
    pointer('pointerup',second);await test.idle();check(moves[1]);
    app.undo();app.undo();await test.idle();check(pose());
    assert(app.history.state===state,'два переноса подряд сохраняют по одному шагу');
  }
}

const source=await (await fetch('keyboard.ru.svg')).text();
await native.testFiles('prepare',{name:'keyboard.svg',text:source});
await native.testFiles('choices',{choices:{opens:['keyboard.svg']}});
assert(await app.files.open()&&app.doc.size>200,'клавиатура открыта с редактируемыми фрагментами');
app.settings.grid.enabled=false;app.renderer.invalidateScene();
app.settings.snapToGrid=false;app.settings.snapToImages=false;
for(const mode of ['move','resize','rotate'])await transform('keyboard',mode);

const photo=document.createElement('canvas');photo.width=800;photo.height=380;
const ink=photo.getContext('2d');ink.fillStyle='#162237';ink.fillRect(0,0,800,380);
ink.fillStyle='#e1ac58';ink.fillRect(15,12,100,60);
const png=await new Promise(resolve=>photo.toBlob(resolve));
await native.testFiles('prepareBytes',{name:'рисунок.png',bytes:new Uint8Array(await png.arrayBuffer())});
await native.testFiles('choices',{choices:{opens:['рисунок.png'],unsaved:['discard']}});
assert(await app.files.open(),'открыта растровая картинка');
app.settings.grid.enabled=false;app.renderer.invalidateScene();
for(const mode of ['move','resize','rotate'])await transform('raster',mode);

// Поворот только картинки под маркером: прежнее место очищается, цвет перекрытия
// и порядок верхнего слоя совпадают с обычной отрисовкой после отрыва.
const raster=[...app.doc.values()][0],center=app.view.toScreen((raster.bbox.minX+raster.bbox.maxX)/2,(raster.bbox.minY+raster.bbox.maxY)/2);
app.selectTool('marker',false);app.chooseColor('#c9514e');app.widthSettings.width=60;
await test.pen([[center.x-220,center.y,.5],[center.x+320,center.y,.5]],1);
app.selectTool('select',false);app.selection.show(raster);await test.idle();
const h=app.selection.handles().find(v=>v.name==='rotate').point;
const right={x:center.x+center.y-h.y,y:center.y};
pointer('pointerdown',h);pointer('pointermove',right);await test.frames();
const live=pixels();pointer('pointerup',right);await test.idle();
const exact=pixels();
for(const dx of [0,40,120,290])for(const dy of [0,6,40,120]){
  const i=pixel(exact,center.x+dx,center.y+dy);
  assert([0,1,2].every(c=>Math.abs(live[i+c]-exact[i+c])<=2),'смешивание маркера над вращаемым PNG');
}

// Растягиваем растр вместе с рукописью. Проверяем ширину чернил и цвет маркера
// между слоями по точному кадру после отрыва.
app.undo();app.selectTool('pen',false);app.chooseColor('#2a8059');app.widthSettings.width=42;
await test.pen([[center.x-200,center.y,.65],[center.x+60,center.y,.65],[center.x+180,center.y-45,.65]],1);
app.selectTool('select',false);app.selection.selectAll();await test.idle();
const mixed=app.selection.handles(),br=mixed.find(v=>v.corner===2).point,tl=mixed.find(v=>v.corner===0).point;
const smaller={x:tl.x+(br.x-tl.x)*.71,y:tl.y+(br.y-tl.y)*.39},free={shiftKey:true};
pointer('pointerdown',br,free);pointer('pointermove',smaller,free);await test.frames();
const resized=pixels();pointer('pointerup',smaller,free);await test.idle();
const settled=pixels();let checkedInk=0;
for(let y=5;y<canvas.height/d-5;y+=3)for(let x=5;x<canvas.width/d-5;x+=3){
  const i=pixel(settled,x,y);
  if(!uniform(settled,i,x,y))continue;
  if(settled[i+1]>settled[i]*1.8&&settled[i+1]>settled[i+2]*1.3)checkedInk++;
  assert(near(resized,i,settled,i,3),'толщина и наложение при растяжении смешанного выделения');
}
assert(checkedInk>30,'проверены внутренние пиксели зелёного штриха');

// Фрагмент в нескольких экранах от начала жеста должен появиться в первом же кадре.
const width=canvas.width/d,height=canvas.height/d,far=4*width;
const remote='<svg xmlns="http://www.w3.org/2000/svg" width="'+(far+180)+'" height="450">'+
  '<path fill="#315ca8" d="M80 160h100v80H80Z"/><path fill="#cc3778" d="M'+far+' 270h160v120h-160Z"/></svg>';
await native.testFiles('prepare',{name:'края.svg',text:remote});
await native.testFiles('choices',{choices:{opens:['края.svg'],unsaved:['discard']}});assert(await app.files.open(),'открыта широкая группа');
const zoom=1/[...app.doc.values()][0].matrix.a; // Один исходный пиксель SVG на экранный.
app.view.restore({x:width/(2*zoom),y:height/(2*zoom),scale:zoom,rotSteps:0});app.settings.grid.enabled=false;
app.selectTool('select',false);app.selection.selectAll();await test.idle();
const pink=(x,y)=>{
  const p=ctx.getImageData(Math.floor(x*d),Math.floor(y*d),1,1).data;
  assert(p[0]===204&&p[1]===55&&p[2]===120,'виден фрагмент, который начинал за пределами экрана');
};
const grab={x:125,y:195},next={x:grab.x-far+180,y:grab.y};
pointer('pointerdown',grab);pointer('pointermove',{x:grab.x+35,y:grab.y});await test.frames();
pointer('pointermove',next);await test.frames();pink(240,315);
pointer('pointerup',next);app.undo();await test.idle();
const handle=app.selection.handles().find(v=>v.corner===2).point,anchor=app.selection.handles().find(v=>v.corner===0).point;
const scaleAt=(p,k)=>({x:anchor.x+(p.x-anchor.x)*k,y:anchor.y+(p.y-anchor.y)*k});
pointer('pointerdown',handle);pointer('pointermove',scaleAt(handle,.9));await test.frames();
const fit=.16;pointer('pointermove',scaleAt(handle,fit));await test.frames();
const inside=scaleAt({x:far+80,y:330},fit);pink(inside.x,inside.y);
pointer('pointerup',scaleAt(handle,fit));await test.idle();pink(inside.x,inside.y);
return {ok:true};
