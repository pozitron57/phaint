// Настоящие Worker, отмена записи и повторный экспорт после правки с прежним id.
const {app,test,generate}=window.__phaint,{files,doc}=app,native=window.phaintNative;
const assert=(ok,message)=>{if(!ok)throw Error(message);};
app.settings.grid.enabled=false;
generate(360);
await test.idle();await test.shot('ink');
const read=name=>native.testFiles('read',{name});
const write=async name=>{
  await native.testFiles('choices',{choices:{saves:[name]}});
  const pending=files.export(),dialog=document.querySelector('.export-dialog');
  dialog.querySelector('[data-format=svg]').click();
  dialog.querySelector('.export-actions button:last-child').click();
  return pending;
};
const original=Worker.prototype.postMessage,hits=[];
let cancel=true;
Worker.prototype.postMessage=function(message,...args){
  const result=original.call(this,message,...args);
  if(message.ink){
    hits.push(message.ink.size);
    if(cancel){cancel=false;setTimeout(()=>test.key('Escape'),30);}
  }
  return result;
};
try{
  await native.testFiles('prepare',{name:'cancel.svg',text:'прежний файл'});
  assert(!await write('cancel.svg')&&!cancel,'Не отменился расчёт контуров');
  assert(await read('cancel.svg')==='прежний файл'&&(await native.testFiles('jobs')).writers===0,'Отмена повредила файл');
  assert(await write('first.svg'),'Первый экспорт');
  const first=await read('first.svg');
  const [stroke]=doc.values();
  app.selectTool('select',false);app.selection.show(stroke);
  assert(await write('single.svg'),'Экспорт выделения');
  app.selection.show(null);
  assert(await write('second.svg')&&await read('second.svg')===first,'Выделение изменило экспорт листа');
  const {bbox}=stroke;
  doc.apply([{...stroke,ox:stroke.ox+11,bbox:{...bbox,minX:bbox.minX+11,maxX:bbox.maxX+11}}],[stroke]);
  assert(await write('moved.svg'),'Экспорт после сдвига');
  const moved=await read('moved.svg');
  const fresh=await files.worker.run('svg',{...files.snapshot(),exportOptions:app.settings.export.svg,
    svgVersion:app.settings.svgVersion,whiteBackground:app.settings.export.svgWhiteBackground});
  assert(moved!==first&&moved===fresh,'Повторно использован устаревший контур');
  if(navigator.hardwareConcurrency>=4){
    assert(hits.join(',')==='0,0,1,360,359','Число повторно использованных контуров '+hits);
  }
  return {ok:true,hits};
}finally{Worker.prototype.postMessage=original;}
