// Разделение SVG сохраняет пиксели, локальные ссылки, группы и результат повторного открытия.
const {app,test}=window.__phaint,native=window.phaintNative;
const assert=(ok,msg)=>{if(!ok)throw new Error(msg);};
app.settings.grid.enabled=false;app.renderer.invalidateScene();
const tiny=document.createElement('canvas');tiny.width=20;tiny.height=10;const tc=tiny.getContext('2d');tc.fillStyle='#315ca8';tc.fillRect(0,0,20,10);
const cases=[
  {name:'скруглённые-клавиши',count:5,body:'<rect width="400" height="300" rx="20" fill="white"/><g stroke="#315ca8" stroke-width="3" fill="#79ad65"><rect x="15" y="25" width="100" height="45" rx="7"/><rect x="140" y="25" width="65" height="45" ry="80"/><rect x="25" y="120" width="180" height="60" rx="22" ry="5"/><rect x="230" y="120" width="100" height="60" rx="5%"/></g>'},
  {name:'наследование-defs',count:2,body:'<defs color="#c9514e"><linearGradient id="g"><stop stop-color="currentColor"/><stop offset="1" stop-color="#315ca8"/></linearGradient></defs><rect x="40" y="40" width="250" height="60" fill="url(#g)"/><rect x="40" y="180" width="120" height="60" fill="#79ad65"/>'},
  {name:'линии-с-круглыми-углами',count:600,body:'<g fill="none" stroke="#315ca8" stroke-linejoin="round" stroke-linecap="round" stroke-width="2" stroke-miterlimit="10">'+Array.from({length:600},(_,i)=>'<path d="M'+(10+i%30*12)+' '+(12+Math.floor(i/30)*12)+'l4 4 5 -2"/>').join('')+'</g>'},
  {name:'группы',count:4,body:`<defs><clipPath id="clip"><circle cx="90" cy="70" r="40"/></clipPath><mask id="mask"><rect width="400" height="300" fill="white"/><circle cx="270" cy="60" r="15" fill="black"/></mask></defs><g clip-path="url(#clip)" fill="#c9514e"><rect x="20" y="20" width="130" height="100"/><circle cx="100" cy="100" r="40"/></g><g mask="url(#mask)" fill="#79ad65"><rect x="200" y="20" width="120" height="90"/></g><image x="40" y="180" width="120" height="60" href="${tiny.toDataURL()}"/><text x="200" y="220" font-size="25" visibility="hidden">скрыто<tspan x="200" visibility="visible">Видно</tspan></text>`},
  {name:'масштаб',count:3,attrs:'viewBox="0 0 200 150"',body:'<defs><symbol id="star" viewBox="0 0 20 20"><path fill="#c9514e" d="M10 0L13 7 20 10 13 13 10 20 7 13 0 10 7 7Z"/></symbol></defs><g transform="translate(15 10) rotate(10)"><use href="#star" x="10" y="10" width="35" height="35"/><use href="#star" x="100" y="90" width="50" height="40"/></g><rect x="10%" y="50%" width="25%" height="15%" rx="6" fill="#315ca8"/>'},
  {name:'прозрачный-корень',count:1,attrs:'opacity=".6"',body:'<rect x="40" y="50" width="200" height="70" fill="#315ca8"/><rect x="140" y="80" width="200" height="70" fill="#c9514e"/>'},
  {name:'группа-multiply',count:2,body:'<rect x="30" y="30" width="310" height="170" fill="#315ca8"/><g style="mix-blend-mode:multiply" opacity=".6"><rect x="60" y="60" width="200" height="80" fill="#79ad65"/><rect x="170" y="90" width="160" height="90" fill="#c9514e"/></g>'},
  {name:'изолированное-смешивание',count:3,body:'<g style="isolation:isolate"><rect x="30" y="30" width="310" height="170" fill="#315ca8"/><rect x="30" y="230" width="150" height="20" fill="#c9514e"/></g><g style="isolation:isolate"><path d="M50 60h100v90H50z" fill="red"/><path d="M100 70h210v80H100z" fill="green" style="mix-blend-mode:multiply"/></g>'},
  {name:'заливка-и-обводка-multiply',count:2,body:'<rect x="30" y="30" width="310" height="190" fill="#315ca8"/><path d="M70 70h225v100H70z" fill="red" stroke="green" stroke-width="35" style="mix-blend-mode:multiply"/>'},
  {name:'смешивание-screen',count:1,body:'<rect x="30" y="30" width="220" height="160" fill="#315ca8"/><path d="M95 70h200v90H95z" fill="green" style="mix-blend-mode:screen"/>'},
  {name:'css',count:1,body:'<style>path:first-of-type{fill:#315ca8}path+path{fill:#c9514e}</style><path d="M40 40h120v60H40Z"/><path d="M40 180h120v60H40Z"/>'},
  {name:'фильтр',count:1,body:'<defs><filter id="blur"><feGaussianBlur stdDeviation="5"/></filter></defs><rect x="40" y="40" width="100" height="60" fill="#315ca8" filter="url(#blur)"/><rect x="40" y="180" width="100" height="60" fill="#c9514e"/>'},
  {name:'обводка-use',count:1,body:'<defs><path id="line" d="M0 0h100" fill="none" stroke="#315ca8" stroke-width="30"/></defs><use href="#line" x="50" y="60"/><use href="#line" x="50" y="200"/>'},
];
const pageWidth=app.view.width/app.view.dpr*.8;
const compare=async(source,bounds=[0,0,pageWidth,pageWidth*300/400])=>{
  await test.idle();const img=new Image(),url=URL.createObjectURL(new Blob([source],{type:'image/svg+xml'}));img.src=url;await img.decode();
  const scene=document.getElementById('scene'),c=document.createElement('canvas');c.width=scene.width;c.height=scene.height;
  const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);const m=app.view.matrix();g.setTransform(m.a,m.b,m.c,m.d,m.e,m.f);g.drawImage(img,...bounds);URL.revokeObjectURL(url);
  const a=scene.getContext('2d').getImageData(0,0,c.width,c.height).data,b=g.getImageData(0,0,c.width,c.height).data;
  let delta=0,ink=0;for(let i=0;i<a.length;i+=4){if(b[i]<240||b[i+1]<240||b[i+2]<240)ink++;if(Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>45)delta++;}
  return delta/Math.max(ink,1);
};
const results=[];
for(const c of cases){
  const source=`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" ${c.attrs??''}>${c.body}</svg>`;
  await native.testFiles('prepare',{name:c.name+'.svg',text:source});await native.testFiles('choices',{choices:{opens:[c.name+'.svg'],unsaved:['discard']}});assert(await app.files.open(),'открытие '+c.name);
  assert(app.doc.size===c.count,c.name+': число объектов '+app.doc.size);
  if(c.name==='скруглённые-клавиши'){
    const keys=[...app.doc.values()];
    assert(keys.slice(0,4).every(o=>o.kind==='vector')&&!keys[0].background,'клавиши стали отдельными путями, скруглённый белый прямоугольник можно выбрать');
  }
  if(c.count===600)assert([...app.doc.values()].every(o=>o.kind==='vector'),'каждая линия открылась контуром');
  let error=await compare(source);assert(error<.05,c.name+': пиксели '+error);
  if(c.name==='группы')await test.shot('groups');
  await native.testFiles('choices',{choices:{saves:[c.name+'-сохранено.svg']}});assert(await app.files.save(true),'сохранение '+c.name);
  const saved=await native.testFiles('read',{name:c.name+'-сохранено.svg'}),parsed=new DOMParser().parseFromString(saved,'image/svg+xml'),ids=[...parsed.querySelectorAll('[id]')].map(e=>e.id);
  assert(new Set(ids).size===ids.length,c.name+': определения SVG независимы');
  const exported=await compare(saved,parsed.documentElement.getAttribute('viewBox').split(/\s+/).map(Number));
  assert(exported<.05,c.name+': видимый SVG вне Phaint '+exported);
  await native.testFiles('choices',{choices:{opens:[c.name+'-сохранено.svg']}});assert(await app.files.open(),'повторное открытие '+c.name);assert(app.doc.size===c.count,'состав сохранён '+c.name);
  error=await compare(source);assert(error<.05,c.name+': повторное открытие меняет пиксели '+error);results.push({name:c.name,count:c.count,error});
}
return {ok:true,cases:results};
