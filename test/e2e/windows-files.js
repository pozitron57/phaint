// Один рабочий файл принадлежит одному окну, в том числе во время открытия.
const {app,test}=window.__phaint,native=window.phaintNative;
const assert=(value,message)=>{if(!value)throw new Error(message);};
const evaluate=(id,code)=>native.testWindows('eval',{id,code:'const {app,test}=window.__phaint;'+code});
const choose=choices=>native.testFiles('choices',{choices});
const prepare=(name,text)=>native.testFiles('prepare',{name,text});
const read=name=>native.testFiles('read',{name});
let warnings=0;
const warned=async(name,id)=>{
  const messages=await native.testFiles('warnings');
  assert(messages.length===warnings+1&&messages.at(-1).includes(name),'одно предупреждение с именем '+name);
  warnings=messages.length;
  assert(await native.testWindows('activate')===id,'активно нужное окно после предупреждения о '+name);
};
await test.pen([[160,180,.3],[360,220,.8]],4);
await choose({saves:['общий.svg']});
assert(await app.files.save(),'первый рисунок сохранён');
const original=await read('общий.svg'),other='уроки/общий.svg';
const otherPath=await prepare(other,original);
await test.pen([[160,280,.3],[360,320,.8]],4);
await choose({opens:[other],unsaved:['cancel']});
assert(!await app.files.open()&&app.files.dirty,'отмена оставляет исходный рисунок и освобождает выбранный файл');
const before=await native.testWindows('list');
const first=before[0].id;
assert(await native.testKeys('menu',{id:'app.newWindow'})==='Cmd+T','меню показывает Cmd+T');
test.key('KeyT',{metaKey:true});
let windows=[];
for(let i=0;i<1000;i++){windows=await native.testWindows('list');if(windows.length===2)break;await test.sleep(10);}
assert(windows.length===2,'Cmd+T открывает второй холст');
const second=windows.find(win=>!before.some(old=>old.id===win.id)).id;
await evaluate(second,'await test.pen([[450,400,.3],[650,440,.8]],4);');
// Единственный ответ «Не сохранять» должен остаться до открытия свободного файла.
await choose({opens:['общий.svg',other],unsaved:['discard'],saves:Array(3).fill('общий.svg')});
for(const recent of [false,true]){
  await native.testWindows('focus',{id:second});
  assert(!await evaluate(second,`return app.files.open(${recent});`),'повторное открытие не заменяет холст');
  await warned('общий.svg',first);
  assert(app.doc.size===2&&app.files.dirty,'рисунок владельца не перечитан с диска');
  assert(await evaluate(second,'return app.files.dirty&&!app.files.file&&app.doc.size===1;'),'второй рисунок остаётся несохранённым');
}
assert((await native.testWindows('list')).length===2,'повторное открытие не создало окно');

await native.testWindows('focus',{id:second});
assert(!await evaluate(second,'return app.files.save(true);'),'нельзя сохранить поверх чужого документа');
await warned('общий.svg',second);
for(const selection of [false,true]){
  assert(!await evaluate(second,`
    app.settings.export.format='svg';
    ${selection?'app.selectAll();':''}
    const pending=app.files.${selection?'save':'export'}();
    document.querySelector('.export-dialog .export-actions button:last-child').click();
    return pending;
  `),'экспорт и сохранение выделения защищают чужой документ');
  await warned('общий.svg',second);
}
assert(await read('общий.svg')===original,'запись в занятый файл не началась');
assert(await evaluate(second,'app.selection.show(null);return app.files.dirty&&app.files.open();'),'одноимённый файл в другой папке свободен');
assert(await native.testFiles('recent')===otherPath,'после отказов открыт именно выбранный файл');
assert(await app.files.save(),'первое окно обновило файл');
const saved=await read('общий.svg');
// Замена файла на диске другой программой по-прежнему запрещает обычный Cmd+S.
await prepare(other,saved);
assert(!await evaluate(second,`app.selectTool('pen',false);await test.pen([[450,400,.3],[650,440,.8]],4);return app.files.save();`),'устаревшая копия не перезаписала файл');
assert(await read(other)===saved,'внешняя запись сохранена точно');
assert(await evaluate(second,'return app.files.dirty;'),'неудачное сохранение не сбросило изменения');
const errors=await native.testFiles('errors');assert(errors.length===1&&errors[0].includes('изменён другой программой'),'причина отказа показана');
app.shortcuts.show();
await evaluate(second,`await app.applyShortcuts(app.settings.keys,{saveSvgVersion:'2.0'});`);
for(let i=0;i<300&&app.settings.saveSvgVersion!=='2.0';i++)await test.sleep(10);
assert(document.querySelector('.shortcut-dialog [name=saveSvgVersion]').value==='2.0','открытые настройки показывают выбор соседнего окна');
document.querySelector('.shortcut-close').click();
await choose({saves:['другой.svg']});
assert(await evaluate(second,'return app.files.save(true);'),'Сохранить как сохраняет второй рисунок');
assert(await read('другой.svg')!==saved,'получились разные рисунки');
const third=await native.testWindows('new');
await choose({opens:[other,'другой.svg']});
assert(await evaluate(third,'return app.files.open();'),'Сохранить как освободило предыдущий путь');
assert(await native.testWindows('close',{id:second}),'второе окно закрыто после сохранения');
assert(await evaluate(third,'return app.files.open();'),'закрытие освободило новый путь');
assert(app.settings.saveSvgVersion==='2.0'&&app.settings.svgVersion==='1.1','выбор версии в соседнем окне не меняет экспорт');
assert(await app.files.save()&&!(await read('общий.svg')).includes('version="1.1"'),'Cmd+S обновляет существующий SVG в выбранной версии');
assert(app.doc.size===2&&!app.files.dirty,'первое окно продолжает работу с сохранённым рисунком');
await native.testWindows('focus',{id:first});
const generation=app.files.generation,state=app.history.state;
await choose({opens:['общий.svg'],reload:false});
for(const recent of [false,true]){
  assert(!await app.files.open(recent),'можно отказаться от повторного чтения');
  await warned('общий.svg',first);
  assert(app.files.generation===generation&&app.history.state===state,'отказ сохраняет историю отмены');
}

// И имя, и признак изменений в заголовке прежние, но путь сменился.
await choose({opens:[other,'общий.svg',other]});
assert(await app.files.open()&&await evaluate(third,'return app.files.open();'),'смена одноимённых документов освободила первый путь');
assert(await app.files.newDocument()&&await evaluate(third,'return app.files.open();'),'Cmd+N освободил второй путь');
await prepare('ошибка.svg','<svg broken');
await choose({opens:['ошибка.svg','ошибка.svg']});
assert(!await app.files.open()&&!app.files.file,'ошибка разбора не заменила холст');
await prepare('ошибка.svg',original);
assert(await evaluate(third,'return app.files.open();'),'после ошибки файл можно открыть в другом окне');

await prepare('вместе.svg',saved);
await choose({opens:['вместе.svg','вместе.svg']});
const [a,b]=await Promise.all([app.files.open(),evaluate(third,'return app.files.open();')]);
assert(a!==b,'при одновременном открытии файл достался ровно одному окну');
await warned('вместе.svg',a?first:third);
assert(await native.testWindows('close',{id:third}),'вспомогательное окно закрыто');
await choose({opens:['общий.svg']});
assert(await app.files.open()&&app.doc.size===2,'исходный рисунок сохранился');
await test.idle();await test.shot('saved');
return {ok:true,protected:true,warnings};
