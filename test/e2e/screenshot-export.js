// Проверка реальных PNG, JPEG, SVGZ и PDF через системные диалоги тестового профиля.
const {app,test}=window.__phaint,native=window.phaintNative;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const canvas=document.createElement('canvas'),w=807,h=440;
canvas.width=w;canvas.height=h;
const ctx=canvas.getContext('2d',{willReadFrequently:true});
ctx.fillStyle='white';ctx.fillRect(0,0,w,h);
ctx.fillStyle='#193c42';ctx.font='24px sans-serif';
ctx.fillText('Измерьте I₁ и I₂ при R = 12 Ом. Каковы показания прибора?',15,42);
ctx.fillRect(35,58,250,1);
const patch=ctx.createImageData(500,280);
for(let y=0,i=0;y<280;y++)for(let x=0;x<500;x++,i+=4){
  const tone=125+55*Math.sin(x/12)+52*Math.cos(y/15)+12*Math.sin((x+y)/9);
  patch.data[i]=patch.data[i+1]=patch.data[i+2]=tone;patch.data[i+3]=255;
}
ctx.putImageData(patch,60,95);
const src=canvas.toDataURL(),clipboard=app.platform.clipboardImage;
app.platform.clipboardImage=async()=>({dataURL:src,width:w/3,height:h/3});
app.input.position={x:100,y:110};await app.pasteImage();app.platform.clipboardImage=clipboard;
app.selectTool('pen',false);await test.pen([[80,310,.2],[140,344,.6],[260,350,.9]],6);
const original=[...app.doc.values()],start=app.history.state;
const change=(sel,value)=>{
  const el=document.querySelector('.export-dialog '+sel);
  el.value=value;el.dispatchEvent(new Event(el.type==='range'?'input':'change'));return el;
};
const run=async(name,mode)=>{
  const path=await native.testFiles('prepare',{name,text:''});
  await native.testFiles('choices',{choices:{saves:[name]}});
  const task=app.files.export(),d=document.querySelector('.export-dialog');
  const fmt=name.endsWith('.pdf')?'pdf':'svg';
  d.querySelector('[data-format="'+fmt+'"]').click();
  if(fmt==='svg'&&d.querySelector('#gzip').checked!==name.endsWith('.svgz'))d.querySelector('#gzip').click();
  change('[aria-label="Сжатие"]',4);
  const control=change('#imageMode',mode);
  assert(control.value===mode,'выбран режим '+mode);
  const q=d.querySelector('#imageQuality');
  assert(q.parentElement.hidden===(mode==='mono'),'для 1 бита скрыто качество');
  if(mode==='hybrid')change('#imageQuality',80);
  await test.frames(2);await test.shot(mode+'-'+fmt);
  d.querySelector('.export-actions .btn:last-child').click();
  assert(await task,'экспорт '+name);return path;
};
const read=name=>native.testFiles('read',{name});
const image=async url=>{const im=new Image();im.src=url;await im.decode();return im;};
const check=async url=>{
  const im=await image(url);
  assert(im.width===w&&im.height===h,'полное разрешение текста');
  ctx.drawImage(im,0,0);
  const pixel=(x,y)=>ctx.getImageData(x,y,1,1).data;
  assert(pixel(80,58)[0]<55&&pixel(80,58)[2]>45,'сохранён цветной штрих толщиной 1 px');
  assert(pixel(200,165)[0]<220&&pixel(700,300)[0]===255,'фото на месте, поля чистые');
};
await run('экспорт.svgz','hybrid');
const blob=new Blob([await native.testFiles('readBytes',{name:'экспорт.svgz'})]);
const svg=await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text();
assert(svg.includes('data:image/jpeg')&&svg.includes('data:image/png')&&svg.includes('<metadata'),'слои записаны');
const recovered=await app.files.worker.run('native',svg);
assert(recovered?.objects.length===2&&recovered.objects[0].kind==='image','после чтения один растр');
await check(recovered.objects[0].source);
const hybrid=await run('слои.pdf','hybrid');
await run('палитра.svg','palette');
const palette=await read('палитра.svg');
assert(!palette.includes('data:image/jpeg'),'палитра без отдельной фотографии');
await check((await app.files.worker.run('native',palette)).objects[0].source);
const mono=await run('бинарный.pdf','mono');
assert(app.settings.export.svg.imageMode==='palette'&&app.settings.export.pdf.imageMode==='mono','режимы запоминаются раздельно');
await run('бинарный.svg','mono');
const bw=(await app.files.worker.run('native',await read('бинарный.svg'))).objects[0].source;
assert(atob(bw.split(',')[1]).charCodeAt(24)===1,'однобитный PNG');
await checkCopies();
async function checkCopies(){
  const o=original[0],copy={...o,id:o.id+55,z:o.z+55,oy:o.oy+180,clip:[{x:0,y:0},{x:120,y:0},{x:120,y:100},{x:0,y:100}]};
  const data={...app.files.snapshot(),svgVersion:'2.0',objects:[o,copy],exportOptions:{quality:'maximum',editable:true,imageMode:'hybrid',imageQuality:80}};
  const xml=await app.files.worker.run('svg',data);
  assert((xml.match(/data:image\/jpeg/g)||[]).length===1&&(xml.match(/<use /g)||[]).length===2,'общие пиксели копий');
  const back=await app.files.worker.run('native',xml);
  assert(back?.objects[1].clip?.length===4&&back.objects[0].source===back.objects[1].source,'копии и обрезка восстановлены');
  await check(back.objects[0].source);
}
assert(start===app.history.state&&original.every(o=>app.doc.get(o.id)===o),'оригиналы и история не изменились');
return {ok:true,hybrid,mono};
