// Растр и вся клавиатура из отдельных SVG-фрагментов должны поворачиваться одним кадром.
const {app,test}=window.__phaint,native=window.phaintNative;
const assert=(value,message)=>{if(!value)throw new Error(message);};
const canvas=document.querySelector('#scene'),ctx=canvas.getContext('2d'),d=app.view.dpr;
const pixels=()=>ctx.getImageData(0,0,canvas.width,canvas.height).data;
const pixel=(data,x,y)=>4*(Math.floor(y*d)*canvas.width+Math.floor(x*d));
const pointer=(type,p)=>test.pointer(type,p.x,p.y,type==='pointerup'?0:.5);

async function rotate(label){
  app.selectTool('select',false);app.selection.selectAll();await test.idle();
  const before=pixels(),originals=[...app.selection.objects],state=app.history.state;
  const handle=app.selection.handles().find(h=>h.name==='rotate').point;
  const center=app.selection.handles().find(h=>h.name==='pivot').anchor;
  const at=(p,angle)=>{
    const x=p.x-center.x,y=p.y-center.y;
    return {x:center.x+x*Math.cos(angle)-y*Math.sin(angle),y:center.y+x*Math.sin(angle)+y*Math.cos(angle)};
  };
  const near=(a,i,b,j,tolerance)=>[0,1,2].every(c=>Math.abs(a[i+c]-b[j+c])<=tolerance);
  const check=angle=>{
    const after=pixels();let bad=0,checked=0;
    for(let y=8;y<canvas.height/d-8;y+=13)for(let x=8;x<canvas.width/d-8;x+=13){
      const p=at({x,y},-angle);
      if(p.x<4||p.y<4||p.x>canvas.width/d-4||p.y>canvas.height/d-4)continue;
      const i=pixel(before,p.x,p.y);
      // Внутри однородных областей результат не зависит от округления контура при повороте.
      if(![-2,0,2].every(dx=>[-2,0,2].every(dy=>near(before,i,before,pixel(before,p.x+dx,p.y+dy),1))))continue;
      checked++;if(!near(before,i,after,pixel(after,x,y),3))bad++;
    }
    assert(checked>600&&bad/checked<.005,label+' угол '+angle+' — неверных пикселей '+bad+' из '+checked);
  };
  pointer('pointerdown',handle);
  let last;
  for(const angle of [.38,-.64,1.2,-1.1,.65]){
    last=at(handle,angle);pointer('pointermove',last);await test.frames();check(angle);
  }
  await test.shot(label);
  pointer('pointerup',last);await test.frames();check(.65);await test.idle();check(.65);
  const final=[...app.selection.objects];
  assert(final.every(o=>o.matrix)&&app.history.state!==state,'поворот применён ко всем объектам');
  app.undo();await test.idle();check(0);
  assert(originals.every(o=>app.doc.get(o.id)===o)&&app.history.state===state,'одна отмена возвращает исходное положение');
  pointer('pointerdown',handle);pointer('pointermove',at(handle,-.64));await test.frames();check(-.64);
  test.key('Escape');pointer('pointerup',at(handle,-.64));await test.idle();check(0);
  assert(app.history.canRedo,'Esc сохраняет прежний повтор');
  app.redo();assert(final.every(o=>app.doc.get(o.id)===o),'повтор восстанавливает точные объекты');
}

const source=await (await fetch('keyboard.ru.svg')).text();
await native.testFiles('prepare',{name:'keyboard.svg',text:source});
await native.testFiles('choices',{choices:{opens:['keyboard.svg']}});
assert(await app.files.open()&&app.doc.size>200,'клавиатура открыта с редактируемыми фрагментами');
app.settings.grid.enabled=false;app.renderer.invalidateScene();
await rotate('keyboard-rotation');

const photo=document.createElement('canvas');photo.width=800;photo.height=380;
const ink=photo.getContext('2d');ink.fillStyle='#162237';ink.fillRect(0,0,800,380);
ink.fillStyle='#e1ac58';ink.fillRect(15,12,100,60);
const png=await new Promise(resolve=>photo.toBlob(resolve));
await native.testFiles('prepareBytes',{name:'рисунок.png',bytes:new Uint8Array(await png.arrayBuffer())});
await native.testFiles('choices',{choices:{opens:['рисунок.png'],unsaved:['discard']}});
assert(await app.files.open(),'открыта растровая картинка');
app.settings.grid.enabled=false;app.renderer.invalidateScene();
await rotate('raster-rotation');

// Поворот только картинки под маркером: прежнее место очищается, цвет перекрытия
// и порядок верхнего слоя совпадают с обычной отрисовкой после отрыва.
app.undo();
const raster=[...app.doc.values()][0],center=app.view.toScreen(raster.width/2,raster.height/2);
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
return {ok:true};
