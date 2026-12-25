// В файле v11 нет готовых рамок. Проверяем и границу страницы, и локальную
// маску ластика, которая должна срезать только начало длинного штриха.
const {app,test}=window.__phaint,native=window.phaintNative;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const samples=Float32Array.of(0,1200,2, 0,0,2, 1200,0,2);
const pts=new Uint8Array(samples.buffer).toBase64();
const stroke={kind:'stroke',brush:'round',id:1,z:1,ox:431.496,oy:388.442,pts,color:'#193480',erasures:[[0,1160,0,1200,42]]};
const data=await app.files.worker.run('decode',JSON.stringify({
  version:11,grid:{enabled:false,step:30},view:{x:stroke.ox,y:stroke.oy,scale:1,rotSteps:1},
  objects:[stroke,{...stroke,id:2,z:2,ox:4000}],
}));
app.settings.grid.enabled=false;
app.view.restore(data.view);
app.doc.replace(data.objects);
app.selectTool('select',false);
const corner=data.objects[0];
app.selection.show(corner);
await test.idle();
let bounds;
for(const format of ['svg','png','jpg','pdf']){
  const name='corner.'+format;
  await native.testFiles('choices',{choices:{saves:[name]}});
  const pending=app.files.export(),dialog=document.querySelector('.export-dialog');
  dialog.querySelector('[data-format="'+format+'"]').click();
  dialog.querySelector('button.btn:last-child').click();
  assert(await pending,'экспорт '+format);
  assert(app.selection.selected===corner,'выделение сохраняется после экспорта');
  const bytes=await native.testFiles('readBytes',{name});
  if(format==='svg'){
    const svg=new DOMParser().parseFromString(new TextDecoder().decode(bytes),'image/svg+xml');
    bounds=svg.documentElement.getAttribute('viewBox').split(' ').map(Number);
    assert(bounds[2]<1500&&!svg.querySelector('metadata'),'экспорт только выделенного штриха');
  }
  const [x,y,w,h]=bounds,canvas=document.createElement('canvas');
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(format==='pdf'){
    const {loadPdf,renderPage}=await import('./pdf-render.js');
    const pdf=await loadPdf({name,data:bytes.toBase64()});
    try{ctx.drawImage(await renderPage(pdf,0,1),0,0,w,h);}
    finally{await pdf.loadingTask.destroy();}
  }else{
    const type={svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg'}[format];
    const img=new Image(),url=URL.createObjectURL(new Blob([bytes],{type}));
    try{img.src=url;await img.decode();ctx.drawImage(img,0,0,w,h);}
    finally{URL.revokeObjectURL(url);}
  }
  function ink(dx,dy){
    const pixels=ctx.getImageData(Math.round(stroke.ox+dx-x)-4,Math.round(stroke.oy+dy-y)-4,9,9).data;
    return pixels.some((v,i)=>i%4===0&&v<120&&pixels[i+3]>120);
  }
  assert(ink(-87,255)&&ink(255,-87),'обе дуги целиком видны в '+format);
  assert(!ink(0,1195)&&ink(1195,0),'стёрт только один конец штриха в '+format);
}
return {ok:true,bounds};
