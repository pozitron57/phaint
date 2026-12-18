// Настройки каждого формата, действительное сжатие, прозрачность и неизменность оригинала.
const {app,test}=window.__phaint,native=window.phaintNative;
const assert=(value,message)=>{if(!value)throw new Error(message);};
const wait=async check=>{for(let i=0;i<500&&!check();i++)await test.sleep(10);assert(check(),'операция завершилась');};
const choose=choices=>native.testFiles('choices',{choices}),read=name=>native.testFiles('read',{name}),bytes=name=>native.testFiles('readBytes',{name});
const tool=id=>app.selectTool(id,false),last=()=>[...app.doc.values()].at(-1);
const drag=async(a,b)=>{test.pointer('pointerdown',...a,.5);test.pointer('pointermove',...b,.5);test.pointer('pointerup',...b,0);await test.idle();};
app.settings.snapToGrid=false;app.settings.grid.enabled=app.settings.grid.save=true;
app.view.restore({x:app.view.width/app.view.dpr/2,y:app.view.height/app.view.dpr/2,scale:1,rotSteps:0});
const canvas=document.createElement('canvas');canvas.width=1600;canvas.height=900;
const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(1600,900);let seed=113;
for(let y=0;y<900;y++)for(let x=0;x<1600;x++){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;const i=(y*1600+x)*4,noise=(seed>>>26)-32;
  pixels.data[i]=60+x/12+noise;pixels.data[i+1]=100+y/9+noise;pixels.data[i+2]=170+40*Math.sin(x/130)*Math.cos(y/60)+noise;pixels.data[i+3]=255;
}
ctx.putImageData(pixels,0,0);const photo=canvas.toDataURL();
const clipboardImage=app.platform.clipboardImage;
app.platform.clipboardImage=async()=>({dataURL:photo,width:240,height:135});app.input.position={x:160,y:200};await app.pasteImage();const originalPhoto=last();
canvas.width=canvas.height=400;ctx.fillStyle='#79ad65';ctx.beginPath();ctx.arc(200,200,170,0,Math.PI*2);ctx.fill();
const transparent=canvas.toDataURL();app.platform.clipboardImage=async()=>({dataURL:transparent,width:80,height:80});app.input.position={x:450,y:230};await app.pasteImage();const originalAlpha=last();
app.platform.clipboardImage=clipboardImage;
tool('arrow');await drag([160,380],[500,380]);const arrow=last();
tool('pen');const points=Array.from({length:500},(_,i)=>[160+i*.7,430+25*Math.sin(i*.035),.4+.2*Math.sin(i*.017)]);await test.pen(points,0);await test.idle();const ink=last();
await choose({saves:['рабочий.svg']});test.key('KeyS',{metaKey:true});await wait(()=>!app.files.busy);
const original=await read('рабочий.svg'),file=app.files.file,state=app.history.state,dirty=app.files.dirty,originalObjects=[...app.doc.values()];
assert(original.includes('version="1.1"')&&original.includes(' xlink:href="data:image/png'),'первый Cmd+S сохраняет SVG 1.1 по умолчанию');
const change=(dialog,label,value)=>{
  const input=dialog.querySelector(label.startsWith('#')?label:`[aria-label="${label}"]`);
  if(input.getAttribute('role')==='radiogroup'){
    const button=input.querySelector(`button[value="${value}"]`);button.click();return button;
  }
  input.value=String(value);input.dispatchEvent(new Event(input.type==='range'?'input':'change'));return input;
};
const begin=async(format,name,save=false)=>{
  await choose({saves:[name]});const pending=save?app.files.save():app.files.export(),dialog=document.querySelector('.export-dialog');
  assert(dialog?.open,'настройки появились до выбора файла');change(dialog,'Формат',format);
  const version=dialog.querySelector('[aria-label="Версия SVG"]');
  assert(version.closest('.export-version').hidden===(save||format!=='svg'),'кнопки версии видны только при экспорте SVG');
  assert([...version.querySelectorAll('button')].map(b=>b.textContent).join('|')==='SVG 1.1|SVG 2.0','две отдельные кнопки версий');
  if(!save)assert(version.querySelector('button[aria-checked=true]').value===app.settings.svgVersion,'нажата кнопка последней версии экспорта');
  assert(!dialog.querySelector('.export-compression,[aria-label="Сохранить редактирование в Phaint"]'),'нет общего сжатия и флажка редактирования');
  assert(dialog.querySelector('#gzip').closest('.export-svg').hidden===(format!=='svg'),'упаковка SVGZ доступна только для SVG');
  if(!save)assert(dialog.querySelector('.export-ink').hidden===(format==='png'||format==='jpg'),'параметры рукописи доступны в SVG и PDF');
  const images=dialog.querySelector('.export-images');
  if(images)assert(images.hidden===(format==='png'||format==='jpg'),'параметры вставленных картинок только в SVG/PDF');
  assert(dialog.querySelector('[aria-label="Качество JPG"]').closest('label').hidden===(format!=='jpg'),'ползунок только у JPG');
  return {pending,dialog};
};
const finish=async({pending,dialog},ok=true)=>{
  [...dialog.querySelectorAll('button')].at(-1).click();assert(await pending===ok,'экспорт завершился с ожидаемым результатом');
};
const decodeImage=async(source)=>{const image=new Image();image.src=source;await image.decode();return image;};
const embeddedImages=svg=>[...new DOMParser().parseFromString(svg,'image/svg+xml').querySelectorAll('image')].map(e=>({
  source:e.getAttribute('href')||e.getAttribute('xlink:href'),width:Number(e.getAttribute('width')),
}));
const sizes={},paths={};
// Прежние профили сжатия и точная загрузка старых файлов проверяются отдельно от нового диалога.
for(const quality of ['maximum','high','compact']){
  const exportOptions={quality,compression:({maximum:0,high:2,compact:4})[quality],editable:true,imageMode:'hybrid',imageQuality:({maximum:100,high:92,compact:80})[quality]};
  const svg=await app.files.worker.run('svg',{...app.files.snapshot(),svgVersion:'2.0',exportOptions});
  sizes[quality]=new TextEncoder().encode(svg).length;
  const data=await app.files.worker.run('native',svg);assert(data?.objects.length===4&&!data.exportOptions,'нативный SVG без временных настроек');
  const [a,b]=data.objects.filter(o=>o.kind==='image'),photoImage=await decodeImage(a.source),alpha=await decodeImage(b.source);
  assert(photoImage.width===({maximum:1600,high:720,compact:360})[quality],`пиксели картинки соответствуют качеству ${quality}: ${photoImage.width}`);
  assert(b.source.startsWith('data:image/png;base64,'),'прозрачная картинка осталась PNG');
  canvas.width=alpha.width;canvas.height=alpha.height;ctx.drawImage(alpha,0,0);assert(ctx.getImageData(0,0,1,1).data[3]===0,'прозрачный угол сохранён');
  assert(a.width===originalPhoto.width&&b.width===originalAlpha.width,'физический размер картинок неизменен');
  const strokes=data.objects.filter(o=>o.kind==='stroke');assert(strokes[0].shape.kind==='arrow'&&strokes[1].pts.every((v,i)=>v===ink.pts[i]),'параметры стрелки и точные отсчёты пера сохранены');
  assert(svg.includes('<pattern '),'сетка сохранена шаблоном');
}
assert(sizes.maximum>sizes.high&&sizes.high>sizes.compact,'качество уменьшает размер SVG');
// Сохранённые в старой версии скрытые параметры не должны менять новый экспорт.
Object.assign(app.settings.export.svg,{editable:true,compression:20,inkMode:'mixed',imageMode:'palette'});
let job=await begin('svg','контуры.svg');change(job.dialog,'Версия SVG','2.0');
assert(job.dialog.querySelector('#inkMode').value==='pressure'&&job.dialog.querySelector('#imageMode').value==='hybrid','скрытые режимы заменяются сохранением нажима и адаптивным сжатием');
await test.shot('svg-settings');await finish(job);
assert(!app.settings.export.svg.editable&&!app.settings.export.svg.compression&&app.settings.export.svg.quality==='maximum','сброшены старое сжатие фигур и вложение данных Phaint');
assert(app.settings.export.svg.inkMode==='pressure'&&app.settings.export.svg.inkTolerance===.12&&app.settings.export.svg.inkWidth===2.9,'нажим и допуск по умолчанию переданы без изменения бегунков');
const plain=await read('контуры.svg');assert(!plain.includes('<metadata')&&await app.files.worker.run('native',plain)===null,'без редактирования записаны обычные контуры');
assert(plain.includes(' href="data:image/png')&&app.settings.svgVersion==='2.0'&&app.settings.saveSvgVersion==='1.1','экспорт запоминает SVG 2.0 отдельно от сохранения');
const withMetadata=await app.files.worker.run('svg',{...app.files.snapshot(),svgVersion:'2.0',exportOptions:{...app.settings.export.svg,editable:true}});
assert(plain.length<withMetadata.length,'экспорт без metadata меньше редактируемой копии с теми же параметрами');
for(const quality of ['maximum','compact']){
  const name=`качество-${quality}.pdf`;paths[quality]=await native.testFiles('prepare',{name,text:''});job=await begin('pdf',name);
  change(job.dialog,'#imageMode',quality==='maximum'?'original':'hybrid');
  if(quality==='compact')await test.shot('pdf-settings');await finish(job);
  const pdf=await bytes(name);sizes[`pdf-${quality}`]=pdf.length;assert(new TextDecoder().decode(pdf.slice(0,5))==='%PDF-','PDF сохранён');
  assert(app.files.lastWrite.bytes===pdf.length&&!app.files.lastWrite.processing,'статистика PDF соответствует записанным байтам');
}
assert(sizes['pdf-compact']<sizes['pdf-maximum'],'компактный PDF меньше максимального');
// Меняем разрешение и качество отдельно, при том же допуске Безье.
const imageSide=(dialog,px)=>{
  const slider=dialog.querySelector('#imageMaxSide');
  for(let i=0;i<=Number(slider.max);i++){
    change(dialog,'#imageMaxSide',i);
    if(slider.getAttribute('aria-valuetext')==='до '+px+' px')return;
  }
  throw new Error('Нет положения для '+px+' px');
};
job=await begin('svg','картинки.svg');
const auto=dialog=>{const side=dialog.querySelector('#imageMaxSide');return side.value===side.max&&dialog.querySelector('#imageQuality').valueAsNumber===80;};
assert(!job.dialog.querySelector('.export-images input[type=checkbox]')&&job.dialog.querySelector('#imageMode').value==='hybrid'&&auto(job.dialog),'по умолчанию автоматическая длина и качество 80 % без отдельных флажков');
imageSide(job.dialog,640);assert(job.dialog.querySelector('#imageQuality').valueAsNumber===80,'длина стороны не меняет качество');
change(job.dialog,'#imageQuality',100);
assert(job.dialog.querySelector('#imageMaxSide').getAttribute('aria-valuetext')==='до 640 px','качество не меняет длину стороны');
await test.shot('image-settings');await finish(job);
const [picture,small]=embeddedImages(await read('картинки.svg'));
assert((await decodeImage(picture.source)).width===640&&picture.source.startsWith('data:image/png;'),'заданы точные пиксели и кодирование без потерь');
assert(picture.width===originalPhoto.width&&(await decodeImage(small.source)).width===400,'маленькая картинка не увеличена, размер на холсте сохранён');
assert(app.settings.export.svg.imageMaxSide===640&&app.settings.export.svg.imageQuality===100,'сохранены настройки картинок SVG');
job=await begin('pdf','картинки.pdf');
assert(auto(job.dialog),'у PDF свой режим авто');
change(job.dialog,'#inkMode','per-stroke');change(job.dialog,'#inkTolerance',.06);
imageSide(job.dialog,480);change(job.dialog,'#imageQuality',55);
const workerClass=Object.getPrototypeOf(app.files.worker),run=workerClass.run;let printed='';
workerClass.run=async function(...args){const result=await run.apply(this,args);if(args[0]==='visual')printed=result;return result;};
try{await finish(job);}finally{workerClass.run=run;}
const pdfImage=await decodeImage(embeddedImages(printed)[0].source);
assert(pdfImage.width===480&&app.settings.export.pdf.imageQuality===55,'настройки картинок дошли до печати PDF');
job=await begin('svg','авто.svg');
const mode=job.dialog.querySelector('#inkMode'),width=job.dialog.querySelector('#inkWidth');
assert([...mode.options].map(o=>o.value).join('|')==='pressure|per-stroke|uniform','три режима толщины');
assert(mode.value==='pressure'&&width.closest('[hidden]'),'по умолчанию нажим, ручная ширина скрыта');
change(job.dialog,'#inkMode','uniform');
assert(!width.closest('[hidden]')&&width.valueAsNumber===2.9,'ручная ширина доступна при единой толщине');
change(job.dialog,'#inkWidth',3.4);change(job.dialog,'#inkTolerance',0);
change(job.dialog,'Формат','pdf');
assert(mode.value==='per-stroke'&&width.closest('[hidden]')&&job.dialog.querySelector('#inkTolerance').valueAsNumber===.06,'параметры почерка PDF независимы от SVG');
change(job.dialog,'Формат','svg');
change(job.dialog,'#imageMaxSide',job.dialog.querySelector('#imageMaxSide').max);
await test.shot('ink-settings');
await finish(job);
assert(app.settings.export.svg.inkMode==='uniform'&&app.settings.export.svg.inkWidth===3.4&&app.settings.export.svg.inkTolerance===0,'единая толщина и отключение упрощения сохранились');
assert(app.settings.export.svg.imageMaxSide===undefined&&app.settings.export.svg.imageQuality===100&&app.settings.export.pdf.imageMaxSide===480,'авто сбрасывает только длину стороны текущего формата');
const rasterImages={};
for(const quality of [25,95]){
  const name=`качество-${quality}.jpg`;job=await begin('jpg',name);change(job.dialog,'Качество JPG',quality);change(job.dialog,'Ширина изображения',1200);
  if(quality===95)await test.shot('jpg-settings');await finish(job);
  const jpg=await bytes(name),url=URL.createObjectURL(new Blob([jpg],{type:'image/jpeg'})),im=await decodeImage(url);rasterImages[quality]=[im.width,im.height];sizes[`jpg-${quality}`]=jpg.length;URL.revokeObjectURL(url);
  assert(app.files.lastWrite.bytes===jpg.length&&!app.files.lastWrite.processing,'статистика JPG соответствует записанным байтам');
}
assert(sizes['jpg-25']<sizes['jpg-95']&&String(rasterImages[25])===String(rasterImages[95]),'качество JPG меняет сжатие, не разрешение');
let baseSize;
for(const width of [600,2400]){
  const name=`ширина-${width}.png`;job=await begin('png',name);change(job.dialog,'Ширина изображения',width);await finish(job);
  const png=await bytes(name),url=URL.createObjectURL(new Blob([png],{type:'image/png'})),im=await decodeImage(url);
  assert(app.files.lastWrite.bytes===png.length&&!app.files.lastWrite.processing,'статистика PNG соответствует записанным байтам');
  assert(im.width===width,'точная ширина PNG');
  if(width===600)baseSize=[im.width,im.height];else assert(Math.abs(im.width-baseSize[0]*4)<4&&Math.abs(im.height-baseSize[1]*4)<4,'высота PNG следует пропорциям');
  if(width===2400){im.style.cssText='position:fixed;left:230px;top:170px;width:760px;background:white;z-index:999';document.body.append(im);await test.frames(2);await test.shot('result');im.remove();}
  URL.revokeObjectURL(url);
}
assert(app.settings.export.svg.inkMode==='uniform'&&app.settings.export.pdf.inkMode==='per-stroke'&&app.settings.export.png.width===2400&&app.settings.export.jpg.quality===95&&app.settings.export.jpg.width===1200,'пресеты форматов независимы');
const remembered=JSON.stringify(app.settings.export),saveSettings=app.platform.saveSettings;let stored;
app.platform.saveSettings=async value=>{stored=structuredClone(value);};await app.flushSettings();app.platform.saveSettings=saveSettings;
assert(JSON.stringify(stored.export)===remembered,'настройки передаются на диск');
job=await begin('jpg','отмена.jpg');change(job.dialog,'Качество JPG',10);job.dialog.querySelector('.export-cancel').click();assert(!await job.pending&&JSON.stringify(app.settings.export)===remembered,'отмена не меняет настройки');
job=await begin('jpg','отмена-файла.jpg');change(job.dialog,'Качество JPG',10);await choose({saves:[]});await finish(job,false);assert(JSON.stringify(app.settings.export)===remembered,'отмена выбора файла не запоминает настройки');
assert(app.history.state===state&&app.files.dirty===dirty&&app.files.file===file&&originalObjects.every(o=>app.doc.get(o.id)===o),'экспорт не изменил рабочий документ');
assert(await read('рабочий.svg')===original,'исходный файл не перезаписан');
// Выбранный объект: Cmd+S спрашивает качество, но не меняет последний формат Cmd+E.
tool('select');app.selection.show(arrow);job=await begin('svg','стрелка.svg',true);assert(job.dialog.querySelector('[data-format="pdf"]').disabled,'формат выделения фиксирован SVG');
assert(!job.dialog.querySelector('.export-images,.export-ink'),'для отдельной стрелки не нужны параметры картинок и рукописи');await finish(job);
assert(app.settings.export.format==='png'&&!((await read('стрелка.svg')).includes('<metadata')),'SVG выделения использует свой пресет, формат Cmd+E сохранён');
// Обычное сохранение всегда содержит полный исходник, независимо от качества экспорта.
tool('pen');assert(await app.files.save(),'обычное сохранение без окна экспорта');assert(await read('рабочий.svg')===original,'полное сохранение сохраняет максимальную точность и картинки');
assert((await native.testFiles('errors')).length===0,'ошибок экспорта нет');
job=await begin('svg','рабочий.svg');change(job.dialog,'Версия SVG','1.1');await finish(job,false);const errors=await native.testFiles('errors');
assert(errors.length===1&&errors[0].includes('другое имя')&&await read('рабочий.svg')===original,'экспорт защищает рабочий исходник');
assert(app.settings.svgVersion==='2.0','ошибка экспорта сохраняет прежнюю версию');
job=await begin('svg','отмена-версии.svg');
job.dialog.querySelector('#gzip').click();change(job.dialog,'#inkMode','per-stroke');change(job.dialog,'#inkTolerance',.5);
const buttons=job.dialog.querySelectorAll('.export-version button');
buttons[1].focus();buttons[1].dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}));
assert(document.activeElement===buttons[0]&&buttons[0].tabIndex===0&&buttons[0].getAttribute('aria-checked')==='true'&&buttons[1].tabIndex===-1,'стрелка переносит фокус и выбирает SVG 1.1');
job.dialog.querySelector('.export-cancel').click();assert(!await job.pending&&app.settings.svgVersion==='2.0','отмена диалога сохраняет прежнюю версию');
assert(!app.settings.export.svg.gzip&&app.settings.export.svg.inkMode==='uniform'&&app.settings.export.svg.inkTolerance===0,'отмена сохраняет прежние настройки SVGZ и рукописи');
await choose({saves:[null]});assert(!await app.files.save(true)&&app.settings.saveSvgVersion==='1.1','отмена имени файла сохраняет прежнюю версию');
tool('select');app.selection.show(originalAlpha);job=await begin('svg','картинка.svg',true);
const side=job.dialog.querySelector('#imageMaxSide');
change(job.dialog,'#imageMaxSide',Number(side.max)-1);change(job.dialog,'#imageQuality',100);
await finish(job);
assert((await read('картинка.svg')).includes(' xlink:href="data:image/png')&&app.settings.svgVersion==='2.0','выделение записано в SVG 1.1 без смены версии экспорта');
assert(app.settings.export.svg.imageMaxSide===0&&app.settings.export.svg.imageQuality===100,'исходное разрешение и качество доступны в Cmd+S выделения');
tool('pen');
const versionDraft=()=>{
  test.key('Comma',{metaKey:true});
  const select=document.querySelector('.shortcut-dialog [name=saveSvgVersion]');
  assert(select.value==='1.1'&&[...select.options].map(o=>o.value).join('|')==='1.1|2.0','настройка версии и значение по умолчанию');
  select.value='2.0';select.dispatchEvent(new Event('change'));
};
versionDraft();document.querySelector('.shortcut-close').click();
assert(app.settings.saveSvgVersion==='1.1','отмена настроек сохранила версию');
versionDraft();await test.frames(2);await test.shot('save-version');
document.querySelector('.shortcut-dialog footer .primary').click();await wait(()=>!app.shortcuts.open);
assert((await native.testKeys('settings')).saveSvgVersion==='2.0','настройка сохранена на диск');
await choose({saves:['новый.svg']});test.key('KeyS',{metaKey:true,shiftKey:true});await wait(()=>!app.files.busy);
const modern=await read('новый.svg');
assert(!modern.includes('version="1.1"')&&modern.includes(' href="data:image/png')&&!modern.includes('xlink:'),'Cmd+Shift+S использует SVG 2.0 из настроек');
const rendered=async svg=>{
  const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
  try{
    const image=await decodeImage(url);canvas.width=image.width;canvas.height=image.height;
    ctx.drawImage(image,0,0);return canvas.toDataURL();
  }finally{URL.revokeObjectURL(url);}
};
assert(await rendered(modern)===await rendered(original),'оба рабочих SVG дают одинаковые пиксели');
return {ok:true,sizes,paths};
