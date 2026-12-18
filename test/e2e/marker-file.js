// Обычная запись и открытие в Electron, смешивание двух жестов, просвет и касание ластиком.
const {app,test}=window.__phaint,native=window.phaintNative;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const {view}=app;
view.restore({x:view.width/view.dpr/2,y:view.height/view.dpr/2,scale:1,rotSteps:0});
app.settings.grid.enabled=false;app.settings.pen.smoothing=0;
app.selectTool('marker');app.chooseColor('#278d60');app.settings.marker.width=30;
const ring=Array.from({length:97},(_,i)=>{
  const angle=i%32*Math.PI/16;
  return [340+115*Math.cos(angle),280+72*Math.sin(angle),.5];
});
await test.pen(ring,1);
await test.pen([[240,202,.5],[410,202,.5]],1);
await test.idle();
const [original,second]=app.doc.values();
const scene=document.querySelector('#scene').getContext('2d');
const region=()=>scene.getImageData(190*view.dpr,175*view.dpr,300*view.dpr,210*view.dpr).data;
const before=region(),file='пятно.svg';
await native.testFiles('choices',{choices:{saves:[file]}});
assert(await app.files.save(true),'сохранение маркера');
assert(app.doc.get(original.id)===original,'сохранение оставляет текущий жест в документе');
await native.testFiles('choices',{choices:{opens:[file]}});
assert(await app.files.open(),'открытие маркера');await test.idle();
const spot=app.doc.get(original.id);
assert(spot.kind==='vector'&&spot.marker&&app.doc.get(second.id).marker,'два отдельных маркера');
const compact=await app.files.worker.run('visual',{...app.files.snapshot(),exportOptions:{quality:'compact',editable:false,compression:12}});
const display=new DOMParser().parseFromString(compact,'image/svg+xml').querySelector('path[style*="multiply"]');
assert(display?.getAttribute('d').length<spot.d.length,'сжатие готового пятна после открытия');
const after=region();let error=0,large=0;
for(let i=0;i<after.length;i++){
  const delta=Math.abs(after[i]-before[i]);error+=delta;if(delta>12)large++;
}
assert(error/after.length<.35&&large/after.length<.002,'совпадение рисунка после открытия: '+error/after.length);
await test.shot('reopened',{x:190,y:175,width:300,height:210});
app.selectTool('select');app.selection.show(spot);app.chooseColor('#315ca8');
app.togglePanel('brush');
const opacity=[...app.panels.brush.el.querySelectorAll('label')].find(label=>label.textContent.includes('Непрозрачность')).querySelector('input');
opacity.value='.3';opacity.dispatchEvent(new Event('input',{bubbles:true}));opacity.dispatchEvent(new Event('change'));
assert(app.doc.get(spot.id).opacity===.3&&app.doc.get(spot.id).fill==='#315ca8','цвет и прозрачность пятна');
app.closePanels();app.selectTool('eraser');app.settings.eraser.original=false;app.settings.eraser.width=8;
await test.pen([[340,280,.5]]);assert(app.doc.size===2,'просвет не стирается');
await test.pen([[440,280,.5],[474,280,.5]]);assert(!app.doc.get(spot.id)&&app.doc.get(second.id),'ластик снимает только один жест');
app.undo();assert(app.doc.get(spot.id)?.opacity===.3,'отмена возвращает весь маркер');

// Сравниваем видимый SVG с независимыми элементами image, включая поля другого соотношения сторон.
const tile=document.createElement('canvas');tile.width=12;tile.height=8;
const brush=tile.getContext('2d');brush.fillStyle='#267b42';brush.fillRect(0,0,9,8);
brush.fillStyle='#dca31e';brush.fillRect(4,3,8,4);
const source=tile.toDataURL(),image=(id,ox,width,height)=>({id,z:id,ox,oy:0,width,height,source,kind:'image',bbox:{minX:ox,minY:0,maxX:ox+width,maxY:height}});
const objects=[{...image(1,0,70,90),erasures:[[12,15,12,30,7]]},image(2,80,100,30)];
const render=async text=>{
  const img=new Image(),url=URL.createObjectURL(new Blob([text],{type:'image/svg+xml'}));
  try{
    img.src=url;await img.decode();
    const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
    const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
    return ctx.getImageData(0,0,img.width,img.height).data;
  }finally{URL.revokeObjectURL(url);}
};
// Геометрия до объединения — та же лента с теми же штрихами. На прозрачном
// фоне сравниваем один слой отдельно, с отражением, просветами, маской и clip.
for(const dots of [false,true]){
  const matrix={a:-1.3,b:.1,c:.2,d:.8,e:0,f:0};
  const mark={...original,ox:0,oy:0,matrix,dash:{length:24,gap:12,round:true,dots},groups:['а','б'],
    clip:[{x:-225,y:-65},{x:0,y:-65},{x:0,y:65},{x:-225,y:65}],erasures:[[-100,-30,-90,40,9]]};
  const data={...app.files.snapshot(),exportBounds:{minX:-30,minY:-100,maxX:345,maxY:100},objects:[mark]};
  const saved=await app.files.worker.run('svg',data),decoded=await app.files.worker.run('native',saved);
  assert(decoded.objects[0].kind==='vector'&&decoded.objects[0].marker,'пятно штрихового маркера');
  const reference=await app.files.worker.run('visual',{...data,objects:[{...mark,marker:false}]});
  const [a,b]=await Promise.all([render(saved),render(reference)]);
  let delta=0,ink=0;
  for(let i=3;i<a.length;i+=4){delta+=Math.abs(a[i]-b[i]);ink+=b[i];}
  assert(ink>0&&delta/ink<.009,'совпадение прозрачности штрихов и точек: '+delta/ink);
}
for(const svgVersion of ['1.1','2.0']){
  const shared=await app.files.worker.run('visual',{...app.files.snapshot(),objects,svgVersion});
  const plain=shared.replace(/<use width="([^"]*)" height="([^"]*)" (xlink:href|href)="#[^"]*"\/>/g,
    (_,w,h,href)=>`<image width="${w}" height="${h}" ${href}="${source}"/>`);
  assert(plain!==shared&&shared.split(source).length===2,'одна копия пикселей');
  const [a,b]=await Promise.all([render(shared),render(plain)]);
  assert(b.some(v=>v>0)&&a.every((v,i)=>v===b[i]),'пиксели SVG '+svgVersion+' с общей картинкой');
}
return {ok:true,meanChannelError:error/after.length};
