// Реальный Worker, WebP/WASM, системный мост, повторная запись и защита вкладки при ошибке.
const {app,test}=window.__phaint,native=window.phaintNative;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const choose=choices=>native.testFiles('choices',{choices});
const bytes=async name=>new Uint8Array(await native.testFiles('readBytes',{name}));
const open=async name=>{await choose({opens:[name]});assert(await app.files.open(),'открытие '+name);};
const unpack=async name=>new Response(new Blob([await bytes(name)]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
const draw=y=>test.pen([[120,y,.1],[160,y+30,.7],[240,y-5,.9],[310,y,.2]],6);
await draw(360);
const stroke=[...app.doc.values()][0];
const canvas=document.createElement('canvas');canvas.width=900;canvas.height=450;
const ctx=canvas.getContext('2d',{willReadFrequently:true});
ctx.fillStyle='white';ctx.fillRect(0,0,900,450);ctx.font='20px sans-serif';ctx.fillStyle='#182234';
for(let y=25;y<440;y+=24)ctx.fillText('Задача № '+y+'.  I = 0,1 A. Измерьте напряжение на участке цепи.   R = 47 Ом',10,y);
const original=ctx.getImageData(0,0,900,450).data;
const source=canvas.toDataURL(),previous=app.platform.clipboardImage;
app.platform.clipboardImage=async()=>({dataURL:source,width:450,height:225});
app.input.position={x:150,y:95};await app.pasteImage();app.platform.clipboardImage=previous;
app.selectTool('pen',false);
const name='урок.phaint';
await choose({saves:[name]});assert(await app.files.save(),'рабочий файл');
const packed=await bytes(name);
assert(app.files.lastWrite.bytes===packed.length&&new TextDecoder().decode(packed.slice(0,6))==='PHAINT','размер и сигнатура');
assert(new DataView(packed.buffer,packed.byteOffset).getUint16(6,true)===3,'документ без PDF тоже имеет версию 3');
assert(new TextDecoder('latin1').decode(packed).includes('WEBPVP8L'),'использован WebP Lossless');
// Новый Worker на каждое сохранение, кэш принадлежит окну. При отмене не теряем
// ни последний записанный файл, ни проверенный wp1 для очередной попытки.
const cache=app.files.pngCache;
assert(cache.size===1,'после успешной записи сохранён один проверенный wp1');
await draw(410);
const post=Worker.prototype.postMessage;
let shared=false;
Worker.prototype.postMessage=function(message,...rest){
  const result=post.call(this,message,...rest);
  if(message.kind==='phaint'){
    shared=message.data.pngCache===cache;
    queueMicrotask(()=>test.key('Escape'));
  }
  return result;
};
try{assert(!await app.files.save()&&shared&&app.files.dirty,'прервана повторная запись с кэшем');}
finally{Worker.prototype.postMessage=post;}
assert(app.files.pngCache===cache&&app.files.lastWrite.bytes===packed.length,'отмена сохранила кэш');
const unchanged=await bytes(name);
assert(unchanged.length===packed.length&&unchanged.every((v,i)=>v===packed[i]),'файл сохранился после отмены');
app.undo();
assert(await app.files.save(),'повторная запись после отмены');
const repeated=await bytes(name);
assert(repeated.length===packed.length&&repeated.every((v,i)=>v===packed[i]),'повторная запись с кэшем совпадает побайтно');
await open(name);
assert(app.files.pngCache!==cache&&app.files.pngCache.size===1,'после открытия кэш получен из проверенных блоков файла');
assert(await app.files.save(),'сохранение после открытия');
const firstRewrite=await bytes(name);
assert(firstRewrite.length===packed.length&&firstRewrite.every((v,i)=>v===packed[i]),'блоки и файл совпадают после открытия');
const ink=()=>app.doc.get(stroke.id).pts;
assert(ink().length===stroke.pts.length&&ink().every((n,i)=>Object.is(n,stroke.pts[i])),'точное восстановление пера');
const image=new Image();image.src=[...app.doc.values()].find(o=>o.kind==='image').source;await image.decode();
ctx.clearRect(0,0,900,450);ctx.drawImage(image,0,0);
const restored=ctx.getImageData(0,0,900,450).data;
assert(original.every((n,i)=>n===restored[i]),'каждый пиксель PNG');
await draw(420);
await choose({opens:[name],unsaved:['save']});
assert(await app.files.open()&&app.doc.size===3&&!app.files.dirty,'Cmd+O того же файла показывает только что сохранённую версию');
assert(await app.files.save()&&!app.files.dirty,'повторный Cmd+S не вызывает диалог');
assert(await app.files.open(true)&&app.doc.size===3,'Cmd+R открывает .phaint');
await choose({saves:['копия.svgz']});
const job=app.files.export(),dialog=document.querySelector('.export-dialog');
dialog.querySelector('[data-format="svg"]').click();
assert(dialog.querySelector('#inkMode').value==='pressure','нажим включён изначально');
dialog.querySelector('#gzip').click();
await test.frames(2);await test.shot('settings');
dialog.querySelector('.export-actions .btn:last-child').click();
assert(await job&&app.files.lastWrite.bytes===(await bytes('копия.svgz')).length,'записаны сжатые байты');
assert(app.files.file.name===name&&!app.files.dirty,'экспорт не меняет рабочий файл');
assert((await app.platform.files.exportFormats(app.files.file)).drawing==='svgz','история экспорта SVGZ');
const text=await unpack('копия.svgz');assert(!text.includes('<metadata')&&text.includes('<path')&&text.includes('<image'),'в экспортном SVGZ только видимые контуры и картинка');
await choose({saves:['рабочий.svgz']});
assert(await app.files.save(true)&&(await unpack('рабочий.svgz')).includes('<metadata'),'Cmd+Shift+S сохраняет полный SVGZ');
await open('рабочий.svgz');
assert(!app.files.pngCache.size,'после перехода к SVGZ кэш прежнего документа очищен');
assert(app.doc.size===3&&ink().length===stroke.pts.length&&ink().every((n,i)=>Object.is(n,stroke.pts[i])),'точные отсчёты после открытия рабочего SVGZ');
await draw(490);assert(await app.files.save()&&(await unpack('рабочий.svgz')).includes('<metadata'),'повторная запись рабочего SVGZ');
await open('копия.svgz');
assert(app.doc.size===3&&[...app.doc.values()].filter(o=>o.kind==='vector').length===2,'экспортный SVGZ открывается как обычный SVG с двумя контурами и картинкой');
const xml='<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><path d="M1 1L4 100L80 50Z" fill="#115581"/></svg>';
const gzip=new Response(new Blob([xml]).stream().pipeThrough(new CompressionStream('gzip')));
await native.testFiles('prepareBytes',{name:'чужой.svgz',bytes:new Uint8Array(await gzip.arrayBuffer())});
await open('чужой.svgz');
assert(app.doc.size===1&&[...app.doc.values()][0].kind==='vector','обычный SVGZ без metadata');
await draw(260);
const state=app.history.state;
const v2=packed.slice();v2[6]=2;
v2.set(new Uint8Array(await crypto.subtle.digest('SHA-256',v2.subarray(0,-32))),v2.length-32);
await native.testFiles('prepareBytes',{name:'v2.phaint',bytes:v2});await choose({opens:['v2.phaint'],unsaved:['discard']});
assert(!await app.files.open()&&app.files.dirty&&app.history.state===state&&app.files.file.name==='чужой.svgz','отказ от v2 сохраняет текущий документ');
assert((await native.testFiles('errors'))[0]?.includes('0.8.8'),'есть подсказка о переносе v2');
packed[25]^=1;
for(const bad of ['ошибка.phaint','ошибка.svgz']){
  await native.testFiles('prepareBytes',{name:bad,bytes:packed});await choose({opens:[bad],unsaved:['discard']});
  assert(!await app.files.open()&&app.files.dirty&&app.history.state===state&&app.files.file.name==='чужой.svgz','повреждение не меняет холст');
}
assert((await native.testFiles('errors')).length===3,'отказ от v2 и два сообщения о повреждении');
return {ok:true,packed:packed.length};
