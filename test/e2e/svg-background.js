// Проверяем видимые пиксели и выбор при записи документа, экспорте и сохранении выделения.
const {app,test}=window.__phaint, native=window.phaintNative;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const choices=choices=>native.testFiles('choices',{choices});
const read=name=>native.testFiles('read',{name});
const layer='rect[data-phaint-layer="background"]';
async function check(text,white,grid){
  const root=new DOMParser().parseFromString(text,'image/svg+xml').documentElement;
  const background=root.querySelector(layer);
  assert(!!background===white,'подложка в SVG');
  assert(!!root.querySelector('pattern')===grid,'сетка выбирается независимо от фона');
  if(white){
    assert([...root.children].find(el=>el.localName!=='metadata')===background,'фон под сеткой и рисунком');
    assert(['x','y','width','height'].map(k=>Number(background.getAttribute(k))).join(' ')===root.getAttribute('viewBox'),'фон точно покрывает viewBox');
  }
  const image=new Image(),url=URL.createObjectURL(new Blob([text],{type:'image/svg+xml'}));
  try{
    image.src=url;await image.decode();
    const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
    const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
    const pixel=ctx.getImageData(4,4,1,1).data;
    assert(white?pixel.every(v=>v===255):pixel[3]===0,'цвет и прозрачность поля рисунка');
  }finally{URL.revokeObjectURL(url);}
}
const saveAs=async(name,whiteBackground)=>{
  await choices({saves:[name],whiteBackground});
  assert(await app.files.save(true)===!!name,'результат сохранения');
};
const open=async name=>{
  await choices({opens:[name],unsaved:['discard']});assert(await app.files.open(),'открытие '+name);
};
app.settings.grid.enabled=app.settings.grid.save=true;
await test.pen([[130,160,.5],[190,215,.6],[260,230,.5]],1);
await saveAs('прозрачный.svg');await check(await read('прозрачный.svg'),false,true);
await saveAs('белый.svg',true);await check(await read('белый.svg'),true,true);
await open('белый.svg');assert(app.doc.size===1,'подложка не стала объектом');
await saveAs(null,false);
assert(await app.files.save(),'повторное сохранение');await check(await read('белый.svg'),true,true);
await saveAs('снова-прозрачный.svg',false);await check(await read('снова-прозрачный.svg'),false,true);

app.selectTool('select',false);app.selection.show([...app.doc.values()][0]);
await choices({saves:['выделение.svg']});
const selection=app.files.save();
const dialog=document.querySelector('.export-dialog'),background=dialog.querySelector('[aria-label="Сохранить белый фон"]');
assert(!background.checked,'исходный выбор экспорта выключен');background.click();
dialog.querySelector('[aria-label="Сохранить сетку"]').click();
dialog.querySelector('[aria-label="Дополнительное сжатие SVG"]').click();
await test.frames();await test.shot('selection');
dialog.querySelector('.export-actions .btn:last-child').click();assert(await selection,'запись выделения');
const optimized=await read('выделение.svg');
assert(!optimized.includes('<metadata')&&app.settings.export.svgWhiteBackground,'SVGO и сохранённый выбор экспорта');
await check(optimized,true,false);
assert(!app.files.snapshot().whiteBackground,'выбор выделения не изменил полный документ');
await open('выделение.svg');assert(app.doc.size===1&&app.files.snapshot().whiteBackground,'импорт SVG без metadata восстановил фон');
await saveAs('после-сжатия.svg',false);await check(await read('после-сжатия.svg'),false,false);
const exported=app.files.export(),options=document.querySelector('.export-dialog');
options.querySelector('[data-format="svg"]').click();
const option=options.querySelector('[aria-label="Сохранить белый фон"]');assert(option.checked,'экспорт помнит свой выбор');option.click();
options.querySelector('[data-format="png"]').click();assert(option.closest('label').hidden,'флажок только у SVG');
options.querySelector('.export-cancel').click();assert(!await exported&&app.settings.export.svgWhiteBackground,'отмена не меняет настройку');
await open('белый.svg');
assert(await app.files.newDocument()&&!app.files.snapshot().whiteBackground,'новый рисунок снова прозрачен');
const empty=await app.files.worker.run('svg',{...app.files.snapshot(),whiteBackground:true,exportOptions:{quality:'maximum',editable:false,svgo:true}});
await native.testFiles('prepare',{name:'пустой.svg',text:empty});await open('пустой.svg');
assert(app.doc.size===0&&app.files.snapshot().whiteBackground,'фон пустого SVG не добавляет объект');
const painted=optimized.replace(/(<rect data-phaint-layer="background"[^>]+fill=")#fff"/,'$1#e03020"');
await native.testFiles('prepare',{name:'внешняя-правка.svg',text:painted});await open('внешняя-правка.svg');
assert(app.doc.size===2&&!app.files.snapshot().whiteBackground,'перекрашенная во внешнем редакторе подложка остаётся рисунком');
return {ok:true};
