// Растровое открытие; страницы PDF, SVG round-trip, оба вида PDF и длинный PNG.
const {app,test}=window.__phaint,native=window.phaintNative;
const assert=(v,m)=>{if(!v)throw new Error(m);};
const choices=choices=>native.testFiles('choices',{choices});
const read=name=>native.testFiles('read',{name}),readBytes=name=>native.testFiles('readBytes',{name});
const windowWidth=app.view.width/app.view.dpr,gridStep=app.settings.grid.step;
const near=(a,b)=>Math.abs(a-b)<1e-4;
const base64=bytes=>{let raw='';for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(raw);};
const sourceBase64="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";
const sourceBytes=Uint8Array.from(atob(sourceBase64),c=>c.charCodeAt(0));
const originalPath=await native.testFiles('prepareBytes',{name:'источник.pdf',bytes:sourceBytes});
const c=document.createElement('canvas');c.width=400;c.height=180;const ctx=c.getContext('2d');ctx.fillStyle='#315ca8';ctx.fillRect(0,0,400,180);ctx.fillStyle='white';ctx.font='24px sans-serif';ctx.fillText('PNG / JPG',24,90);
for(const extension of ['png','jpg']){
 const blob=await new Promise(r=>c.toBlob(r,extension==='png'?'image/png':'image/jpeg'));
 await native.testFiles('prepareBytes',{name:'картинка.'+extension,bytes:new Uint8Array(await blob.arrayBuffer())});await choices({opens:['картинка.'+extension],unsaved:['discard']});
 assert(await app.files.open(),'открытие '+extension);const image=[...app.doc.values()][0];assert(image.kind==='image'&&image.width===400&&image.height===180&&!image.pdfPage,'картинка с исходными пропорциями');
 assert(near(image.bbox.maxX-image.bbox.minX,.8*windowWidth)&&app.view.scale===1&&app.settings.grid.step===gridStep,'картинка вписана по ширине, клетка исходного размера');
 app.selectTool('select',false);app.selection.selectAll();assert(app.selection.objects.length===1,'обычная картинка выбирается M');app.selection.show(null);
 await choices({saves:['картинкаp.svg']});assert(await app.files.save(true),'картинка сохраняется рабочим SVG');assert((await native.testFiles('lastDialog')).defaultPath.endsWith('/картинка.phaint'),'имя рабочей копии картинки');
}
const openMode=async mode=>{
 await choices({opens:['источник.pdf'],unsaved:['discard']});
 const opening=app.files.open();
 for(let i=0;i<200&&!document.querySelector('.pdf-open-dialog[open]');i++)await test.sleep(10);
 const dialog=document.querySelector('.pdf-open-dialog[open]');
 assert(dialog?.textContent.includes('источник.pdf'),'выбор режима для выбранного файла');
 assert(dialog.querySelector('[data-mode="originals"] span').textContent==='Страницы будут по возможности разобраны на объекты. Линии, надписи и картинки можно выбирать, двигать и удалять по отдельности.','пояснение к разбору PDF');
 if(!mode)await test.shot('open-modes');
 dialog.querySelector(mode?`[data-mode="${mode}"]`:'button:last-child').click();
 return opening;
};
const oldDoc=app.files.generation;
assert(!await openMode(null)&&app.files.generation===oldDoc,'отмена выбора оставляет прежний документ');
assert(await openMode('screenshots'),'открытие PDF: '+JSON.stringify(await native.testFiles('errors')));
await test.sleep(500);await test.idle();await test.shot('first-page');
const pages=[...app.doc.values()];assert(pages.length===3&&pages.every(o=>o.pdfPage),'три страницы');
assert(pages[0].width===480&&pages[0].height===640&&Math.abs(pages[1].width-1120/3)<.001&&pages[1].height===560,'обрезка и поворот учитываются');
const k=.8*windowWidth/pages[0].width;
assert(near(pages[0].bbox.maxX,windowWidth*.8)&&near(app.view.toScreen(0,0).x,windowWidth*.1)&&app.view.scale===1&&app.settings.grid.step===gridStep,'PDF вписан при исходной сетке');
assert(near(pages[1].oy,640*k+48)&&near(pages[2].oy,1200*k+96),'страницы одна под другой с промежутком');
app.selectTool('select',false);app.selection.selectAll();assert(app.selection.objects.length===3,'Cmd+A выбирает все страницы');
app.selection.show(pages[0]);assert(app.selection.objects[0]===pages[0],'выбор одной страницы');app.selection.show(null);
const draw=async(x,y,x2,y2)=>{
 app.view.restore({scale:1,rotSteps:0,x:(x+x2)/2,y:(y+y2)/2});await test.idle();
 const a=app.view.toScreen(x,y),b=app.view.toScreen(x2,y2);await test.pen([[a.x,a.y,.5],[b.x,b.y,.5]],2);await test.idle();
};
app.settings.snapToGrid=false;app.selectTool('line',false);app.chooseColor('#c9514e');app.settings.line.width=6*k;
for(const page of pages)await draw(page.ox+60*k,page.oy+110*k,page.ox+200*k,page.oy+110*k);
await draw(550*k,80*k,620*k,140*k); // Пометка вне всех страниц: только SVG/длинный лист.
const notes=[...app.doc.values()].filter(o=>!o.pdfPage);
app.selectTool('eraser',false);app.settings.eraser.width=24;app.settings.eraser.original=false;
await draw(130*k,110*k,130*k,110*k);assert(pages.every(p=>app.doc.get(p.id)===p),'выключенный режим защищает страницы');assert(!app.doc.get(notes[0].id),'ластик стирает пометки');app.undo();
app.settings.eraser.original=true;await draw(130*k,110*k,130*k,110*k);assert(app.doc.get(pages[0].id).erasures?.length===1,'одно касание оставило одну маску на странице');app.undo();
app.selectTool('select',false);app.selection.selectAll();assert(app.selection.objects.length===7,'Cmd+A выбирает страницы и пометки');app.selection.show(null);
// В .phaint v3 миниатюры не записываются. Проверяем оригинал, пометки и вывод до и после.
const visibleBefore=await app.files.worker.run('svg', {...app.files.snapshot(),exportOptions:{editable:false}});
const beforeSource=pages[0].source;
await choices({saves:['подложки.phaint']});assert(await app.files.save(true),'сохранение подложек в .phaint');
assert(pages[0].source===beforeSource,'запись не меняет живую подложку');
await choices({opens:['подложки.phaint']});assert(await app.files.open(),'повторное открытие .phaint с PDF');
const reloaded=app.files.snapshot(),restoredPage=reloaded.objects.find(o=>o.pdfPage?.index===0);
assert(reloaded.pdf.data===sourceBase64&&restoredPage.source===beforeSource,'исходный PDF и миниатюра побайтно совпадают');
assert(JSON.stringify(restoredPage.pdfPage)===JSON.stringify(pages[0].pdfPage)&&restoredPage.width===pages[0].width&&restoredPage.height===pages[0].height,'сохранены размеры и матрица');
assert(reloaded.objects.filter(o=>o.kind==='stroke').length===notes.length,'пометки остались отдельными штрихами');
assert(visibleBefore===await app.files.worker.run('svg',{...reloaded,exportOptions:{editable:false}}),'точное совпадение векторного экспорта');
assert(await app.files.save(),'повторная запись');
const packed=await readBytes('подложки.phaint'),header=new DataView(packed.buffer,packed.byteOffset);
assert(header.getUint16(6,true)===3&&packed.length===24+header.getUint32(16,true)+sourceBytes.length+32,'единственное вложение v3 — исходный PDF');
const second=await app.files.worker.run('open-phaint',packed);
assert(second.objects.filter(o=>o.pdfPage&&o.source==='').length===3,'все три страницы восстановятся из PDF');
await choices({saves:['1889p.svg']});assert(await app.files.save(true),'рабочий SVG с PDF');
let svg=await read('1889p.svg'),data=await app.files.worker.run('native',svg);
assert(data.pdf.data===sourceBase64&&data.objects.filter(o=>o.pdfPage).length===3&&data.objects.filter(o=>o.kind==='stroke').length===4,'SVG хранит оригинал и все пометки');
assert(data.objects.filter(o=>o.pdfPage).every(o=>o.kind==='svg'),'страницы в рабочем SVG векторные');
assert((svg.match(/<image\b/g)||[]).length===1,'в SVG только исходная маленькая картинка, без растров страниц');
await choices({opens:['1889p.svg']});assert(await app.files.open(),'повторное открытие рабочего SVG');app.selection.selectAll();assert(app.selection.objects.length===7,'страницы редактируются после SVG');app.selection.show(null);
const restored=[...app.doc.values()].filter(o=>o.pdfPage).sort((a,b)=>a.pdfPage.index-b.pdfPage.index);
app.selectTool('eraser',false);app.settings.eraser.original=true;await draw(240*k,300*k,240*k,400*k);
assert(app.doc.get(restored[0].id).erasures?.length&&app.doc.get(restored[1].id)===restored[1],'векторная страница после SVG стирается отдельно');app.undo();
const module=await import('./pdf-render.js'),outputs={original:originalPath};
const set=(dialog,name,value)=>{if(name==='Формат'){const button=dialog.querySelector(`[data-format="${value}"]`);button.click();return button;}const input=dialog.querySelector(`[aria-label="${name}"]`);input.value=String(value);input.dispatchEvent(new Event(input.type==='range'?'input':'change'));};
let previousFormat='svg';
const exportFile=async(format,name,layout='pages')=>{
 const path=await native.testFiles('prepare',{name,text:''});await choices({saves:[name]});const pending=app.files.export(),dialog=document.querySelector('.export-dialog');
 assert(dialog.querySelector(`[data-format="${previousFormat}"]`).getAttribute('aria-checked')==='true','ожидаемый формат при открытии диалога: '+previousFormat);set(dialog,'Формат',format);
 if(format==='pdf'){
  assert(!dialog.querySelector('[aria-label="Страницы PDF"]').closest('label').hidden,'есть выбор страниц');set(dialog,'Страницы PDF',layout);
  const grid=dialog.querySelector('[aria-label="Сохранить сетку"]');
  assert(grid.disabled===(layout==='pages'),'сетка доступна для длинного листа, но не для исходных страниц');
  assert(grid.checked===(layout==='sheet'),'выбор сетки восстановлен при возврате к длинному листу');
 }
 if(format==='png'||format==='jpg')set(dialog,'Ширина в пикселях',900);
 await test.shot(format+'-'+layout+'-settings');[...dialog.querySelectorAll('button')].at(-1).click();assert(await pending,'экспорт '+name+': '+JSON.stringify(await native.testFiles('errors')));previousFormat=format;return path;
};
await exportFile('svg','1889.svg');
const svgBytes=app.files.lastWrite.bytes,proposed=await native.testFiles('lastDialog');
const exportedSvg=await read('1889.svg');
assert(!exportedSvg.includes('phaint-source')&&!exportedSvg.includes(sourceBase64)&&exportedSvg.includes('<path'),'экспорт страниц сохраняет видимые контуры без рабочего исходника PDF');
assert(proposed.defaultPath===originalPath.replace('источник.pdf','1889.svg'),'при первом экспорте 1889.svg предлагается в той же папке');
outputs.pages=await exportFile('pdf','страницы.pdf');outputs.sheet=await exportFile('pdf','лист.pdf','sheet');
const multipage=await module.loadPdf({name:'страницы.pdf',data:base64(await readBytes('страницы.pdf'))});
assert(multipage.numPages===3,'один PDF с тремя страницами');
const originals=await module.loadPdf({name:'источник.pdf',data:sourceBase64});
const svgErrors=[];
for(let i=0;i<3;i++){
 const reference=await module.renderPage(originals,i,3),page=data.objects.find(o=>o.pdfPage?.index===i);
 const image=new Image(),url=URL.createObjectURL(new Blob([page.source],{type:'image/svg+xml'}));
 try{
  image.src=url;await image.decode();const canvas=document.createElement('canvas');canvas.width=reference.width;canvas.height=reference.height;
  const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,canvas.width,canvas.height);
  const a=ctx.getImageData(0,0,canvas.width,canvas.height).data,b=reference.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
  let sum=0,changed=0;for(let k=0;k<a.length;k+=4){let max=0;for(let j=0;j<3;j++){const delta=Math.abs(a[k+j]-b[k+j]);sum+=delta;max=Math.max(max,delta);}if(max>64)changed++;}
  const metrics={mae:sum/(a.length/4*3),changed:changed/(a.length/4)};svgErrors.push(metrics);
  assert(metrics.mae<1.5&&metrics.changed<.005,`внешний SVG на масштабе 300 %, страница ${i}: ${JSON.stringify(metrics)}`);
  canvas.width=canvas.height=reference.width=reference.height=1;
 }finally{URL.revokeObjectURL(url);}
}
const countColor=(canvas,red)=>{const p=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;let count=0;for(let i=0;i<p.length;i+=4)if(red?p[i]>150&&p[i+1]<140&&p[i+2]<140:p[i]<90&&p[i+1]<150&&p[i+2]>140)count++;return count;};
for(let i=0;i<3;i++){
 const before=await module.renderPage(originals,i,1),after=await module.renderPage(multipage,i,1);
 assert(before.width===after.width&&before.height===after.height,'исходные размеры страницы '+i);
 assert(countColor(after,true)>countColor(before,true)+700,'пометка видна на странице '+i);
 assert(Math.abs(countColor(after,false)-countColor(before,false))<20,'оригинал не закрыт белой подложкой пометок '+i);
 before.width=before.height=after.width=after.height=1;
}
await originals.loadingTask.destroy();await multipage.loadingTask.destroy();
const sheet=await module.loadPdf({name:'лист.pdf',data:base64(await readBytes('лист.pdf'))});assert(sheet.numPages===1,'длинный PDF — одна страница');await sheet.loadingTask.destroy();
outputs.png=await exportFile('png','лист.png');const png=new Image();png.src='data:image/png;base64,'+base64(await readBytes('лист.png'));await png.decode();assert(png.naturalWidth===900&&png.naturalHeight>2000,'длинный PNG всего холста');
assert(base64(await readBytes('источник.pdf'))===sourceBase64,'исходный PDF не изменён');
// Маркеры обязаны умножать цвет исходного PDF и друг друга, а белое перо — закрывать его.
const marker=async(x,x2)=>{app.selectTool('marker',false);app.chooseColor('#78a95f');await draw(x*k,320*k,x2*k,320*k);};
const white=async(x,x2)=>{app.selectTool('line',false);app.chooseColor('#ffffff');app.settings.line.width=10;await draw(x*k,320*k,x2*k,320*k);};
await marker(60,420);await white(130,165);await marker(200,420);await white(260,300);await marker(280,420);
app.view.restore({scale:1/k,rotSteps:0,x:240*k,y:320*k});await test.sleep(300);await test.idle();await test.shot('markers');
const samples=[100,150,230,270,290,360],scene=document.querySelector('#scene').getContext('2d');
const expected=samples.map(x=>{const p=app.view.toScreen(x*k,320*k);return [...scene.getImageData(Math.round(p.x*app.view.dpr),Math.round(p.y*app.view.dpr),1,1).data];});
for(const layout of ['pages','sheet']){
 const data={...app.files.snapshot(),exportOptions:{quality:'maximum',editable:false,grid:'paths'}};
 const {request,bytes}=await app.files.process('Проверка PDF…',async op=>{
  const request=await app.files.pdfRequest(data,layout,op);
  return {request,bytes:await app.files.nativePdf(op,id=>app.platform.files.annotatedPdf(request,id))};
 });
 const name='маркер-'+layout+'.pdf';outputs['marker'+layout]=await native.testFiles('prepareBytes',{name,bytes});
 const pdf=await module.loadPdf({name,data:base64(bytes)}),canvas=await module.renderPage(pdf,0,1);
 const actual=samples.map(x=>[...canvas.getContext('2d').getImageData(Math.round(layout==='sheet'?x*k-request.bounds.x:x),Math.round(layout==='sheet'?320*k-request.bounds.y:320),1,1).data]);
 assert(actual.every((color,n)=>color.slice(0,3).every((v,i)=>Math.abs(v-expected[n][i])<=5)),`цвет маркера/пера PDF ${layout}: ${JSON.stringify({expected,actual})}`);
 await pdf.loadingTask.destroy();
}
app.view.restore({scale:.43/k,rotSteps:0,x:280*k,y:808*k});await test.sleep(500);await test.idle();await test.shot('all-pages');
// Редактируем страницу с собственной обрезкой и поворотом. Маска, порядок и положение
// должны совпасть в рабочем SVG, постраничном PDF и длинном листе.
const originalPage=restored[1],local=(o,x,y)=>{
 const m=o.matrix??{a:1,b:0,c:0,d:1,e:0,f:0};
 return {x:o.ox+m.e+m.a*x+m.c*y,y:o.oy+m.f+m.b*x+m.d*y};
};
const currentPage=()=>app.doc.get(originalPage.id);
app.settings.snapToGrid=false;app.settings.snapToImages=false;
app.settings.eraser.original=true;app.selectTool('eraser',false);app.settings.eraser.width=48*k;
const hole=local(currentPage(),100,240);await draw(hole.x,hole.y,hole.x,hole.y);
assert(currentPage().erasures?.length,'маска на повёрнутой странице PDF');
app.selectTool('select',false);app.selection.show(currentPage());
const focus=local(currentPage(),originalPage.width/2,originalPage.height/2);
app.view.restore({scale:.65/k,rotSteps:0,x:focus.x,y:focus.y});await test.idle();
const drag=async(a,b)=>{test.pointer('pointerdown',a.x,a.y,.55);test.pointer('pointermove',b.x,b.y,.55);await test.frames();test.pointer('pointerup',b.x,b.y,0);await test.idle();};
let a=app.view.toScreen(focus.x-45*k,focus.y-70*k);
await drag(a,{x:a.x+80,y:a.y-50});assert(!near(currentPage().ox,originalPage.ox),'страница перенесена в X');
let handles=app.selection.handles(),corner=handles.find(h=>h.corner===2).point,anchor=handles.find(h=>h.corner===0).point;
await drag(corner,{x:anchor.x+.83*(corner.x-anchor.x),y:anchor.y+.83*(corner.y-anchor.y)});
assert(near(currentPage().matrix.a,k*.83),'размер страницы изменён');
handles=app.selection.handles();a=handles.find(h=>h.name==='rotate').point;const pivot=handles.find(h=>h.name==='pivot').anchor;
const angle=.43,r=pivot.y-a.y;
await drag(a,{x:pivot.x+r*Math.sin(angle),y:pivot.y-r*Math.cos(angle)});
assert(Math.abs(currentPage().matrix.b)>.1,'страница повёрнута');
app.selection.show(null);
const onPage=async(x,y,x2,y2)=>{const a=local(currentPage(),x,y),b=local(currentPage(),x2,y2);await draw(a.x,a.y,b.x,b.y);};
app.selectTool('line',false);app.chooseColor('#2b9b56');app.settings.line.width=12*k;
await onPage(45,240,170,240);
const green=[...app.doc.values()].at(-1);app.selectTool('select',false);app.selection.show(green);app.selection.reorder('back');app.selection.show(null);
app.selectTool('line',false);app.chooseColor('#c9514e');await onPage(65,290,190,290);
app.selectTool('select',false);app.selection.show(restored[2]);app.selection.remove();
await choices({saves:['изменённый.svg']});assert(await app.files.save(true),'сохранение правок страниц');
await choices({opens:['изменённый.svg']});assert(await app.files.open(),'повторное открытие правок страниц');
assert(currentPage()?.erasures?.length&&Math.abs(currentPage().matrix.b)>.1&&!app.doc.get(restored[2].id),'после открытия сохранены маска, поворот и удаление');
const snap=app.files.snapshot();
const locations=[[100,240,[43,155,86]],[155,240,[255,255,255]],[140,290,[201,81,78]]];
const colorsMatch=(color,want)=>want.every((v,i)=>Math.abs(v-color[i])<7);
const screenColor=(x,y)=>{const p=app.view.toScreen(x,y);return scene.getImageData(Math.round(p.x*app.view.dpr),Math.round(p.y*app.view.dpr),1,1).data;};
const middle=local(currentPage(),130,260);app.view.restore({scale:1/k,rotSteps:0,x:middle.x,y:middle.y});await test.idle();
for(const [x,y,want] of locations){const p=local(currentPage(),x,y);assert(colorsMatch(screenColor(p.x,p.y),want),'цвет на холсте '+x+','+y);}
await test.shot('edited-page');
for(const layout of ['pages','sheet']){
 const {request,bytes}=await app.files.process('Проверка PDF…',async op=>{
  const request=await app.files.pdfRequest(snap,layout,op);
  return {request,bytes:await app.files.nativePdf(op,id=>app.platform.files.annotatedPdf(request,id))};
 });
 const file=await module.loadPdf({name:layout+'.pdf',data:base64(bytes)});
 assert(file.numPages===(layout==='pages'?2:1),'экспорт исключает удалённую страницу');
 const canvas=await module.renderPage(file,layout==='pages'?1:0,1),g=canvas.getContext('2d');
 for(const [x,y,want] of locations){
  const world=local(currentPage(),x,y),i=layout==='pages'?x:world.x-request.bounds.x,j=layout==='pages'?y:world.y-request.bounds.y;
  const actual=[...g.getImageData(Math.round(i),Math.round(j),1,1).data];
  assert(colorsMatch(actual,want),'маска и наложение '+layout+' '+JSON.stringify({x,y,actual,want}));
 }
 await file.loadingTask.destroy();
}
app.selection.show(currentPage());await app.clipboard.copy();
const copied=await app.platform.readClipboardSvg();assert(!copied.includes(sourceBase64),'в буфере только выбранная страница');
await app.clipboard.paste();const copy=app.selection.objects[0];
assert(copy.kind==='svg'&&!copy.pdfPage&&copy.erasures?.length&&copy.id!==originalPage.id,'страница вставлена независимым векторным объектом с маской');
assert(await openMode('originals'),'открытие PDF по объектам');
const artwork=app.files.snapshot(),paper=artwork.pdfPaper;
assert(!artwork.pdf&&paper.length===3&&paper[1].width===280&&paper[1].height===420,'рамки учитывают CropBox и поворот');
assert(artwork.objects.every(o=>!o.pdfPage)&&artwork.objects.some(o=>o.groups?.length)&&artwork.objects.some(o=>o.kind==='vector'),'линии и надписи стали объектами');
const image=artwork.objects.find(o=>o.kind==='image');
assert(image,'встроенное изображение — отдельный объект');
app.selectTool('select',false);app.selection.show(image);app.deleteSelection();
await choices({saves:['объекты.svg']});assert(await app.files.save(true),'рабочий SVG разобранных страниц');
await choices({opens:['объекты.svg']});assert(await app.files.open(),'повторное открытие рабочего SVG без выбора режима');
assert(JSON.stringify(app.files.snapshot().pdfPaper)===JSON.stringify(paper)&&![...app.doc.values()].some(o=>o.kind==='image'),'рамки и удаление восстановились');
const edited=await exportFile('pdf','объекты.pdf','pages');
const editedPdf=await module.loadPdf({name:'объекты.pdf',data:base64(await readBytes('объекты.pdf'))});
assert(editedPdf.numPages===3,'сохранена в том числе пустая страница');
const editedPage=await module.renderPage(editedPdf,0,1);
const sampleColor=editedPage.getContext('2d').getImageData(380,140,1,1).data;
assert(sampleColor[0]>245&&sampleColor[1]>245&&sampleColor[2]>245,'удалённые пиксели не вернулись при экспорте PDF');
await editedPdf.loadingTask.destroy();outputs.objects=edited;
assert(!(await native.testFiles('errors')).length,'нет ошибок');
// Контрольная сумма верна, но номер страницы отсутствует в самом PDF.
const invalid={...second,objects:second.objects.map(o=>o.pdfPage?{...o,pdfPage:{...o.pdfPage,index:999}}:o)};
const invalidFile=await app.files.worker.run('phaint',invalid),generation=app.files.generation;
await native.testFiles('prepareBytes',{name:'неверная-страница.phaint',bytes:invalidFile.bytes});
await choices({opens:['неверная-страница.phaint']});
assert(!await app.files.open()&&app.files.generation===generation,'ошибка ссылки не заменила открытый документ');
assert((await native.testFiles('errors')).some(s=>s.includes('Не найдена исходная страница PDF')),'сообщение о неверной странице');
return {ok:true,outputs,png:[png.naturalWidth,png.naturalHeight],svgBytes,svgErrors};
