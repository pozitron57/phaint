// Русская схема клавиш целиком появляется за один кадр при открытии и вставке.
const {app,test}=window.__phaint,native=window.phaintNative;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const source=await (await fetch('keyboard.ru.svg')).text();
const scene=document.querySelector('#scene'),probe=document.createElement('canvas');
probe.width=96;probe.height=64;
const ctx=probe.getContext('2d',{willReadFrequently:true});
function fingerprint(){
  ctx.drawImage(scene,0,0,probe.width,probe.height);
  const pixels=ctx.getImageData(0,0,probe.width,probe.height).data;
  let hash=0;
  for(let i=0;i<pixels.length;i+=4)hash=Math.imul(hash,31)+(pixels[i]<<16)+(pixels[i+1]<<8)+pixels[i+2]|0;
  return hash;
}
async function observe(action){
  await test.idle();
  const before=fingerprint(),frames=new Set(),start=performance.now();
  let raf,first;
  const sample=()=>{
    const hash=fingerprint();
    frames.add(hash);
    if(hash!==before&&first===undefined)first=performance.now()-start;
    raf=requestAnimationFrame(sample);
  };
  sample();
  try{await action();await test.idle();}finally{cancelAnimationFrame(raf);}
  const after=fingerprint();
  assert(before!==after&&first!==undefined,'на холсте появилась схема');
  frames.delete(before);frames.delete(after);
  return {partial:frames.size,firstMs:Math.round(first),idleMs:Math.round(performance.now()-start)};
}
await native.testFiles('prepare',{name:'клавиши.svg',text:source});
await native.testFiles('choices',{choices:{opens:['клавиши.svg']}});
const open=await observe(async()=>assert(await app.files.open(),'схема открыта'));
const count=app.doc.size;
assert(count>150,'подписи и клавиши доступны по отдельности');
await app.files.newDocument();app.selectTool('pen',false);
await test.pen([[100,300,.5],[180,420,.5],[270,335,.5]],2);
const original=[...app.doc.values()][0];
app.platform.readClipboardSvg=async()=>source;
app.input.position={x:90,y:55};
const paste=await observe(()=>app.clipboard.paste());
assert(app.doc.size===count+1&&app.selection.objects.length===count,'вставлена вся группа контуров');
await test.shot('pasted');
app.undo();assert(app.doc.size===1&&app.doc.get(original.id)===original,'одна отмена возвращает прежний рисунок');
assert(!open.partial&&!paste.partial,'показаны промежуточные кадры '+JSON.stringify({open,paste}));
return {ok:true,count,open,paste};
