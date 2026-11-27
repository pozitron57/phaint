// Сетка старого и нового экспорта становится сеткой холста. Штрихи остаются объектами в X.
const {app,test}=window.__phaint,native=window.phaintNative;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const open=async(name,text)=>{
  await native.testFiles('prepare',{name,text});
  await native.testFiles('choices',{choices:{opens:[name],unsaved:['discard']}});
  assert(await app.files.open(),'открытие '+name);await test.idle();
};
const legacy=`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="60 210 400 300">
  <defs><pattern id="a" width="30" height="30" patternUnits="userSpaceOnUse"><path d="M0 0H30V30H0Z" fill="none" stroke="#c9d5e6" stroke-width=".5"/></pattern></defs>
  <path fill="url(#a)" d="M60 210h400v300H60z" data-phaint-grid="true"/>
  <path fill="none" stroke="#9eafc9" stroke-width="1.5" d="M60 210h400v300H60z" data-phaint-grid="true"/>
  <g transform="translate(60 210)" fill="#315ca8"><path fill-rule="evenodd" d="M40 32h210v40H40z M65 45h20v12H65z"/><path d="M45 100h150v22H45z"/>
  <path fill="#79ad65" opacity=".5" style="mix-blend-mode:multiply" d="M135 20h100v135H135z"/></g></svg>`;
const pixel=(x,y)=>{
  const p=app.view.toScreen(x,y),d=app.view.dpr;
  return Array.from(document.querySelector('#scene').getContext('2d').getImageData(Math.round(p.x*d),Math.round(p.y*d),1,1).data).slice(0,3).join(',');
};
const click=(x,y)=>{
  const p=app.view.toScreen(x,y);
  test.pointer('pointerdown',p.x,p.y,.5);test.pointer('pointerup',p.x,p.y,0);
};
const toggle=async()=>{test.key('KeyG');await test.idle();};
const checkGrid=async()=>{
  assert(app.settings.grid.enabled&&app.settings.grid.step===30,'исходный шаг в координатах рисунка');
  const objects=[...app.doc.values()],state=app.history.state;
  assert(pixel(305,330)==='201,213,230','линия проходит через исходный узел');
  const ink=pixel(220,255);assert(ink.split(',').every((v,i)=>Math.abs(Number(v)-[36,77,117][i])<=1),'цвет перекрытия маркера '+ink);
  await toggle();
  assert(!app.settings.grid.enabled&&pixel(305,330)==='255,255,255'&&pixel(220,255)===ink,'G скрывает сетку целиком');
  await toggle();
  assert(pixel(305,330)==='201,213,230'&&objects.every(o=>app.doc.get(o.id)===o)&&app.history.state===state,'G возвращает сетку, состав и история рисунка сохранены');
};
app.settings.grid.enabled=false;app.settings.grid.step=17;
await open('старый.svg',legacy);await checkGrid();
const [first,second,marker]=[...app.doc.values()];
assert(app.doc.size===3&&marker.multiply&&marker.opacity===.5,'два штриха и прозрачный маркер');
app.selectTool('select',false);
click(305,330);assert(!app.selection.selected,'линия сетки не выбирается');
click(155,240);assert(app.selection.selected===first,'штрих рядом с линией сетки');
click(150,322);assert(app.selection.selected===second,'второй штрих');
click(270,265);assert(app.selection.selected===marker,'маркер на пересечении');
test.key('Delete');assert(app.doc.size===2&&app.doc.get(first.id)===first,'удалён только маркер');
test.key('KeyZ',{metaKey:true});assert(app.doc.get(marker.id)===marker,'отмена удаления');
test.key('KeyA',{metaKey:true});assert(app.selection.objects.length===3,'Cmd+A выбирает все контуры');
app.selection.show(null);await test.shot('visible');await toggle();await test.shot('hidden');await toggle();

const data=app.files.snapshot(),exportSvg=(data,svgo)=>app.files.worker.run('svg',{...data,exportOptions:{quality:'maximum',compression:0,editable:false,svgo}});
const parse=s=>new DOMParser().parseFromString(s,'image/svg+xml').documentElement;
const plain=await exportSvg(data,false),compact=await exportSvg(data,true),layer=parse(plain).firstElementChild;
assert(layer.getAttribute('data-phaint-layer')==='grid'&&layer.querySelector('pattern'),'отдельная сетка под штрихами');
assert(parse(compact).firstElementChild.outerHTML===layer.outerHTML&&!compact.includes('<metadata'),'SVGO получает только рисунок');
await open('сжатый.svg',compact);assert(app.doc.size===3,'повторный экспорт сохраняет три объекта');await checkGrid();
const saved=await app.files.worker.run('svg',app.files.snapshot());
await open('рабочий.svg',saved);assert(app.doc.size===3,'повторное открытие рабочего SVG');await checkGrid();
const hidden=await exportSvg({...data,grid:{...data.grid,save:false}},true);
assert(!parse(hidden).querySelector('pattern'),'отключённая сетка отсутствует в видимом SVG');
await open('без-сетки.svg',hidden);assert(!app.settings.grid.enabled&&app.settings.grid.step===30&&app.doc.size===3,'экспорт без сетки открывается с выключенной G');
await toggle();assert(pixel(305,330)==='201,213,230','G включает сетку с сохранённым шагом');
const blank=await exportSvg({...data,objects:[],emptyBounds:{minX:60,minY:210,maxX:460,maxY:510}},true);
await open('пустой.svg',blank);assert(!app.doc.size&&app.settings.grid.enabled,'сетка пустого файла не создаёт объект');
const shared=legacy.replace('</svg>','<rect x="100" y="360" width="60" height="40" fill="url(#a)"/></svg>');
await open('общий-шаблон.svg',shared);
assert(app.doc.size===4&&[...app.doc.values()].some(o=>o.kind==='svg'&&o.source.includes('<pattern')),'шаблон по-прежнему доступен обычной фигуре');
app.settings.grid.enabled=false;app.settings.grid.step=19;
await open('сторонний.svg',legacy.replaceAll(' data-phaint-grid="true"',''));
assert(app.doc.size===5&&app.settings.grid.step===19&&!app.settings.grid.enabled,'узор стороннего SVG остаётся рисунком');
const readClipboard=app.platform.readClipboardSvg;
try{
  app.platform.readClipboardSvg=async()=>compact;await app.clipboard.paste();
  assert(app.doc.size===8&&app.selection.objects.length===3&&app.settings.grid.step===19&&!app.settings.grid.enabled,'вставка приносит только штрихи и сохраняет сетку текущего холста');
}finally{app.platform.readClipboardSvg=readClipboard;}
return {ok:true,paths:3,step:30};
