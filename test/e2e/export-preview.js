// Проверяем образцы при перетаскивании, смене картинки и формата,
// пока предыдущий вариант ещё обрабатывается в Worker.
const {app,test}=window.__phaint;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const fixture=document.createElement('canvas'),ctx=fixture.getContext('2d');
const paste=async(width,height,y)=>{
  const dataURL=fixture.toDataURL();
  app.platform.clipboardImage=async()=>({dataURL,width,height});
  app.input.position={x:150,y};
  await app.pasteImage();
};
// Маленькая по числу пикселей картинка идёт первой и занимает больше места на холсте.
fixture.width=240;fixture.height=120;
ctx.fillStyle='#ffde6e';ctx.fillRect(0,0,240,120);
ctx.fillStyle='#315ca8';ctx.fillRect(20,25,120,40);
await paste(480,240,350);
const screenshot=new Image();
screenshot.src='./export-circuit.png';
await screenshot.decode();
fixture.width=screenshot.naturalWidth;fixture.height=screenshot.naturalHeight;
ctx.drawImage(screenshot,0,0);
await paste(398,103,180);
app.selectTool('pen',false);
await test.pen([[130,130,.2],[155,110,.7],[200,140,.9],[250,120,.2]],1);
const saved=JSON.stringify(app.settings.export);
const pending=app.files.export(),dialog=document.querySelector('.export-dialog');
const el=selector=>dialog.querySelector(selector);
const change=(selector,value)=>{
  const input=el(selector);input.value=String(value);
  input.dispatchEvent(new Event(input.type==='range'?'input':'change',{bubbles:true}));
};
el('[data-format="svg"]').click();
const [ink,stroke,picture,result]=dialog.querySelectorAll('.export-comparison canvas');
const frame=async()=>{
  for(let i=0;i<250&&result.hasAttribute('aria-busy');i++)await test.sleep(20);
  assert(!result.hidden&&!result.hasAttribute('aria-busy'),'готов предпросмотр картинки');
  return result.toDataURL();
};
const sizes=(before,after)=>{
  const captions=[...dialog.querySelectorAll('.export-images figcaption')].map(c=>c.textContent.replace(/\s+/g,' '));
  assert(captions[0].includes(before+' px')&&captions[1].includes(after+' px'),'разрешение до и после обработки — '+captions.join(', '));
  return captions;
};
const initial=await frame(),original=picture.toDataURL(),hand=ink.toDataURL(),exact=stroke.toDataURL();
assert(initial!==original&&hand.length>5000&&original.length>1000,'видны исходные образцы и обработанная картинка');
const captions=sizes('1592 × 412','1592 × 412');
assert(captions.every(c=>/\d\s*(КБ|KB)/i.test(c)),'для скриншота указан объём оригинала и результата в КБ');
assert(!dialog.textContent.includes('Весь рисунок')&&!dialog.textContent.includes('.phaint'),'нет лишних подписей');
const content=el('.export-content');
if(innerWidth>=840&&innerHeight>=650)assert(content.scrollHeight<=content.clientHeight,'оба примера видны без прокрутки');
await test.shot('both');
const slider=el('#inkTolerance'),r=slider.getBoundingClientRect();
for(const type of ['pointerdown','pointermove','pointerup']){
  (type==='pointerdown'?slider:window).dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'pen',pointerId:54,
    button:0,buttons:type==='pointerup'?0:1,clientX:type==='pointerdown'?r.left:r.right,clientY:r.top}));
  if(type==='pointermove')assert(stroke.toDataURL()!==exact&&ink.toDataURL()===hand,'допуск меняет только правую букву до отпускания пера');
}
const simplified=stroke.toDataURL();
change('#inkMode','per-stroke');
assert(stroke.toDataURL()!==simplified,'учитывается средняя толщина');
change('#inkMode','uniform');
change('#inkWidth',1.3);
change('#imageQuality',10);
assert(await frame()!==initial,'качество меняет палитру скриншота');
assert(sizes('1592 × 412','1592 × 412')[1]!==captions[1],'при том же разрешении меняется объём сжатой картинки');
change('#imageMaxSide',0);
const small=await frame();
assert(small!==initial&&picture.toDataURL()===original,'уменьшилась детализация правой картинки');
await test.shot('small');
change('#imageMode','original');
assert(await frame()===original,'оригинал игнорирует скрытый размер и качество');
change('#imageMode','mono');
change('#imageMaxSide',el('#imageMaxSide').max);
const mono=await frame();
assert(mono!==original&&mono!==small,'однобитный предпросмотр учитывает размер');
await test.shot('mono');
change('#imageMode','hybrid');
for(let i=10;i<100;i+=5)change('#imageQuality',i);
el('[data-format="pdf"]').click();
assert(await frame()===initial&&stroke.toDataURL()===exact,'последний результат принадлежит PDF');
change('#imageMaxSide',14);
const limited=await frame();
const reported=sizes('1592 × 412','1400 × 362')[1];
const exported=await app.files.worker.run('svg',{...app.files.snapshot(),exportOptions:{
  quality:'maximum',editable:false,imageMode:'hybrid',imageQuality:80,imageMaxSide:1400,
}});
const xml=new DOMParser().parseFromString(exported,'image/svg+xml');
const encoded=[...xml.querySelectorAll('image')].map(e=>e.getAttribute('href')||e.getAttribute('xlink:href'));
const kb=Math.max(...encoded.map(url=>atob(url.split(',')[1]).length))/1000;
assert(reported.replace(',','.').includes(String(Math.round(kb*10)/10)),'вес в подписи совпадает с реальным растром SVG');
assert(limited!==initial&&picture.toDataURL()===original,'лимит действует только на экспортируемую копию');
await test.shot('limit');
el('.export-image-next').click();
await frame();
sizes('240 × 120','240 × 120');
assert(picture.toDataURL()!==original,'следующая картинка меньше лимита и не увеличена');
el('.export-image-prev').click();
await frame();
sizes('1592 × 412','1400 × 362');
const clickImage=(canvas,x,y)=>{
  const box=canvas.getBoundingClientRect();
  canvas.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:box.left+box.width*x,clientY:box.top+box.height*y}));
};
const zoomed=picture.toDataURL(),zoomedResult=result.toDataURL();
clickImage(picture,.5,.5);
const wholeResult=await frame(),whole=picture.toDataURL();
assert(whole!==zoomed&&wholeResult!==zoomedResult,'щелчок по оригиналу показывает обе картинки целиком');
await test.shot('whole');
clickImage(result,.15,.55);
assert(await frame()!==wholeResult&&picture.toDataURL()!==whole,'щелчок по результату увеличивает фрагмент на обеих картинках');
sizes('1592 × 412','1400 × 362');
await test.shot('detail');
change('#imageQuality',20);
el('.export-cancel').click();
assert(!await pending&&!dialog.isConnected&&JSON.stringify(app.settings.export)===saved,'отмена во время предпросмотра оставляет прежние настройки');
