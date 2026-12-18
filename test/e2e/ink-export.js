// Два непрерывных росчерка с нажимом. Повторяем движения по одинаковым часам,
// чтобы сравнить реальные SVG/PDF разных сборок на одном и том же вводе.
const {app,test}=window.__phaint,native=window.phaintNative;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const {view}=app,live=document.getElementById('live');
view.restore({x:view.width/view.dpr/2,y:view.height/view.dpr/2,scale:1,rotSteps:0});
app.settings.grid.enabled=app.settings.grid.save=false;
let time=2000;
function point(type,x,y,pressure){
  const event=new PointerEvent(type,{pointerId:6,pointerType:'pen',isPrimary:true,clientX:x,clientY:y,
    pressure,bubbles:true,cancelable:true,button:type==='pointermove'?-1:0,buttons:type==='pointerup'?0:1});
  Object.defineProperty(event,'timeStamp',{value:time});time+=7;live.dispatchEvent(event);
}
for(const [tool,y,color] of [['pen',160,'#254a81'],['fountain',305,'#8a354e']]){
  app.selectTool(tool);app.chooseColor(color);
  Object.assign(app.settings[tool],{width:7,pressure:.85,smoothing:0,speed:0});
  let x=0,py=0;
  for(let i=0;i<=8*56;i++){
    const a=2*Math.PI*(i%56)/56,lap=i/56;
    x=300+115*Math.sin(a)+.9*Math.sin(lap*.9);
    py=y+44*Math.sin(2*a)+.7*Math.sin(lap*1.1);
    point(i?'pointermove':'pointerdown',x,py,.5+.46*Math.cos(a+.48*lap));
  }
  point('pointerup',x,py,0);
}
await test.idle();
const originals=[...app.doc.values()];
assert(originals.length===2&&originals[0].brush==='round'&&originals[1].nibAngle!==undefined,'ручка и перо');
assert(originals.every(o=>o.pts.length>600&&Math.max(...o.pts.filter((_,i)=>i%3===2))-Math.min(...o.pts.filter((_,i)=>i%3===2))>3),'переменный нажим обоих штрихов');
const save=async name=>native.testFiles('choices',{choices:{saves:[name]}});
await save('work.svg');assert(await app.files.save(true),'запись рабочего рисунка');
const paths={};
for(const [format,name] of [['svg','ink.svg'],['pdf','ink.pdf']]){
  await save(name);
  const pending=app.files.export(),dialog=document.querySelector('.export-dialog');
  dialog.querySelector('[data-format="'+format+'"]').click();
  assert(!dialog.querySelector('[aria-label="Сохранить редактирование в Phaint"],#export-compression'),'у экспорта нет настроек редактирования и общего сжатия');
  assert(dialog.querySelector('#inkTolerance').valueAsNumber===.12&&dialog.querySelector('#inkMode').value==='pressure','по умолчанию сохраняется нажим с допуском 0,12');
  dialog.querySelector('button.btn:last-child').click();
  assert(await pending,'экспорт '+format);paths[format]=app.files.lastWrite.bytes;
}
const svg=await native.testFiles('read',{name:'ink.svg'});
assert(!svg.includes('<metadata')&&!svg.includes('<image'),'отдельные векторные пути');
const svgDoc=new DOMParser().parseFromString(svg,'image/svg+xml'),root=svgDoc.documentElement;
assert(root.querySelectorAll('path').length===2,'один видимый путь на жест');
const vb=root.getAttribute('viewBox').split(' ').map(Number);
const canvas=document.createElement('canvas'),s=view.dpr;
canvas.width=vb[2]*s;canvas.height=vb[3]*s;
const ctx=canvas.getContext('2d',{willReadFrequently:true}),img=new Image(),url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
try{img.src=url;await img.decode();ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);}
finally{URL.revokeObjectURL(url);}
const topLeft=view.toScreen(vb[0],vb[1]);
const original=document.getElementById('scene').getContext('2d').getImageData(Math.round(topLeft.x*s),Math.round(topLeft.y*s),canvas.width,canvas.height).data;
const exported=ctx.getImageData(0,0,canvas.width,canvas.height).data;
let error=0,ink=0;
for(let i=0;i<original.length;i+=4){error+=Math.abs(original[i]-exported[i]);ink+=255-original[i];}
assert(ink>0&&error/ink<.02,'сравнение SVG с нарисованным контуром: '+error/ink);
await native.testFiles('choices',{choices:{opens:['work.svg']}});
assert(await app.files.open(),'открытие рабочего рисунка');
const restored=[...app.doc.values()];
assert(restored.every((o,i)=>o.kind==='stroke'&&o.nibAngle===originals[i].nibAngle&&o.nibAspect===originals[i].nibAspect&&
  o.pts.length===originals[i].pts.length&&o.pts.every((v,j)=>Object.is(v,originals[i].pts[j]))),'восстановлены положение и толщина каждого отсчёта');
await test.idle();await test.shot('strokes',{x:160,y:94,width:280,height:274});
const nib=restored[1];
app.selectTool('select');app.selection.show(nib);app.selection.width(1.25);
const wider=app.doc.get(nib.id);
assert(wider.pts.every((v,i)=>i%3===2?v===Math.fround(Math.max(.3,Math.min(240,nib.pts[i]*1.25))):v===nib.pts[i]),'правка толщины после открытия');
app.undo();app.selectTool('eraser');app.settings.eraser.width=9;app.settings.eraser.original=false;
const cross=view.toScreen(nib.ox+nib.pts[0],nib.oy+nib.pts[1]);
await test.pen([[cross.x,cross.y,.5]]);
assert(!app.doc.get(nib.id)&&app.doc.get(restored[0].id)&&[...app.doc.values()].some(o=>o.nibAngle===nib.nibAngle),'ластик разделяет перьевой штрих');
app.undo();assert(app.doc.get(nib.id)?.pts.length===nib.pts.length,'отмена возвращает полный штрих');
const bytes=await native.testFiles('readBytes',{name:'ink.pdf'});
const path=await native.testFiles('prepareBytes',{name:'ink-verify.pdf',bytes});
return {ok:true,path,work:await native.testFiles('size',{name:'work.svg'}),...paths,error:error/ink};
