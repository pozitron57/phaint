// Три файла при старте. С --visible проверяем ещё и фокус после анимации Space.
const {app,test}=window.__phaint,native=window.phaintNative;
const list=()=>native.testWindows('list');
const initial=await list();
if(initial.length!==3)throw new Error('Лишние окна при запуске '+JSON.stringify(initial));
for(const {id} of initial)await native.testWindows('eval',{id,code:'return window.__phaint.app.files.ready;'});
// Готовность рендерера может опередить ready-to-show всех трёх окон.
// Проверяем фокус после окончания системного перехода между Space.
await test.sleep(2400);
const state=[];
for(const {id,focused,visible,bounds} of await list()){
  const info=await native.testWindows('eval',{id,code:`
    const {app}=window.__phaint,info=await window.phaintNative.windowInfo();
    return {name:app.files.name,objects:app.doc.size,fullscreen:app.fullscreen,active:info.activeSpace,tabbed:info.tabbed};
  `});
  state.push({id,focused,visible,bounds,...info});
}
const assert=(ok,msg)=>{if(!ok)throw new Error(msg+' '+JSON.stringify(state));};
assert(state.map(w=>w.name).join(',')==='one.svg,two.svg,three.svg','порядок запроса');
assert(state.every(w=>w.objects===1&&!w.tabbed),'каждый рисунок в своём окне');
if(state.some(w=>w.visible)){
  const fullscreen=app.settings.startFullscreen;
  const target=state[fullscreen?0:2];
  assert(target.focused&&target.active,'клавиши получает окно видимого Space');
  assert(state.every((w,i)=>w.fullscreen===(fullscreen&&i===0)),'полный экран только у первого окна');
}
await test.shot('first');
return state;
