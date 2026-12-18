// Проверяем пиксели образцов во время перетаскивания, в том числе после
// смены формата, пока предыдущий вариант ещё обрабатывается в Worker.
const {app,test}=window.__phaint;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const fixture=document.createElement('canvas');
fixture.getContext('2d').fillRect(50,40,120,40);
app.platform.clipboardImage=async()=>({dataURL:fixture.toDataURL(),width:300,height:150});
app.input.position={x:180,y:200};
await app.pasteImage();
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
const initial=await frame(),original=picture.toDataURL(),hand=ink.toDataURL(),exact=stroke.toDataURL();
assert(initial!==original&&hand.length>5000&&original.length>5000,'видны исходные образцы и обработанная картинка');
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
assert(await frame()!==initial,'качество меняет палитру схемы');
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
change('#imageQuality',20);
el('.export-cancel').click();
assert(!await pending&&!dialog.isConnected&&JSON.stringify(app.settings.export)===saved,'отмена во время предпросмотра оставляет прежние настройки');
