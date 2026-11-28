// Два запуска с одним --test-data; при включённой настройке нужен --visible для настоящего Space.
const {app,test}=window.__phaint, native=window.phaintNative;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const initial=app.settings.startFullscreen;
const started=async()=>{
  const state=await native.windowInfo();
  return app.fullscreen===initial && state.fullscreen===initial && (!initial || !state.native || ((state.styleMask&1)!==0 && state.titlebarHidden));
};
for(let i=0;i<100 && !await started();i++)await test.sleep(100);
assert(await started(),'Первое окно использует сохранённый режим');
app.shortcuts.show();
const checkbox=()=>document.querySelector('.shortcut-dialog [name=startFullscreen]');
assert(checkbox().checked===initial,'Галочка соответствует профилю');
checkbox().click();
document.querySelector('.shortcut-close').click();
app.shortcuts.show();
assert(checkbox().checked===initial,'Отмена сохранила исходный выбор');
checkbox().click();
await test.shot('settings');
document.querySelector('.shortcut-dialog footer .primary').click();
for(let i=0;i<300 && app.shortcuts.open;i++)await test.sleep(10);
assert(!app.shortcuts.open && (await native.testKeys('settings')).startFullscreen===!initial,'Галочка сохранена на диск');
assert((await native.windowInfo()).fullscreen===initial,'Сохранение действует со следующего запуска');
if(initial){
  await native.toggleFullscreen();
  for(let i=0;i<100 && (app.fullscreen || (await native.windowInfo()).fullscreen);i++)await test.sleep(100);
  assert(!app.fullscreen,'Из полноэкранного режима можно выйти вручную');
}
const second=await native.testWindows('new');
const info=await native.testWindows('eval',{id:second,code:'return [window.__phaint.app.settings.startFullscreen,(await window.phaintNative.windowInfo()).fullscreen];'});
assert(info[0]===!initial && !info[1],'Новое окно видит настройку и открывается в обычном режиме: '+JSON.stringify(info));
return {initial,saved:!initial};
