// Нормализация, конфликты и сопоставление клавиш не зависят от DOM и раскладки.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Actions,comboLabel,heldCombo,shortcutSearchBindings,normalizeCombo,validCombo,menuAccelerator} from '../src/core/actions.ts';
import {GESTURES} from '../src/core/shortcut-info.ts';
import {mergeSettings} from '../src/core/settings.ts';
import {registerActions} from '../src/actions-list.ts';
import type {App} from '../src/app.ts';
const key=(code:string,mods={})=>({code,ctrlKey:false,altKey:false,shiftKey:false,metaKey:false,...mods});
test('у каждого инструмента есть пояснение в настройках',()=>{
  const actions=new Actions();
  registerActions({actions} as App);
  for(const command of actions.list())if(command.id.startsWith('tool.'))assert.ok(command.description,command.id);
});
test('поиск полного сочетания отличает клавишу от начала названия модификатора',()=>{
  const keys=['Cmd+Shift+KeyS','Cmd+KeyS','Cmd+Shift+KeyE','Alt+Cmd','Ctrl+Comma','Alt+KeyX'];
  for(const [query,key] of [['Cmd+S',keys[1]],['⌘⇧S',keys[0]],['cmd+alt',keys[3]],['Ctrl+,',keys[4]],['Option+X',keys[5]]]){
    assert.deepEqual(shortcutSearchBindings(keys,'',query),[key]);
  }
});
test('прямые клавиши цвета и штриха совместимы с пользовательскими назначениями перебора',()=>{
  const actions=new Actions();
  registerActions({actions} as App);
  const bindings={KeyQ:'color.blue',KeyW:'color.green',KeyE:'color.red',Digit1:'style.solid',Digit2:'style.dashed',Digit3:'style.dotted',
    KeyA:'tool.arrow','Shift+KeyA':'tool.arrowBoth','Ctrl+KeyA':'selection.flipArrowHead',KeyH:'tool.hyperbola','Shift+KeyH':'tool.adiabat',
    KeyD:'tool.pen',KeyF:'tool.fountain',KeyX:'tool.select','Alt+KeyX':'tool.selectBox','Cmd+Shift+KeyE':'tool.eraser','Cmd+KeyA':'edit.selectAll',Tab:'color.palette'};
  for(const [combo,id] of Object.entries(bindings)){
    assert.ok(actions.keysOf(id).includes(combo));
    assert.deepEqual(actions.conflicts(id,combo),[]);
  }
  assert.deepEqual(actions.keysOf('style.dash'),[]);
  assert.equal(actions.match(key('Digit5')),undefined);
  assert.deepEqual(mergeSettings({keys:{'style.dots':['KeyJ'],'tool.pen':['Digit5']}}).keys,{'tool.pen':['Digit5']});
  actions.setOverrides(actions.preserveCustomBindings({'style.dash':['Digit2'],'color.palette':['KeyQ'],'tool.eraser':['KeyE']}));
  assert.equal(actions.match(key('Digit2')),'style.dash');
  assert.equal(actions.match(key('KeyQ')),'color.palette');
  assert.equal(actions.match(key('KeyE')),'tool.eraser');
  assert.equal(actions.match(key('Tab')),undefined);
  assert.equal(actions.match(key('Digit3')),'style.dotted');
});
test('поиск клавиши плюс учитывает основной и цифровой блоки и текущие назначения',()=>{
  const match=(keys:string[],query:string)=>shortcutSearchBindings(keys,'Увеличить + масштаб',query)!==null;
  for(const keys of [[],['Ctrl+KeyK'],['Ctrl+Shift','Equal','NumpadEqual']])assert.equal(match(keys,'+'),false);
  for(const key of ['NumpadAdd','Alt+NumpadAdd','Shift+Equal','Ctrl+Shift+Equal'])assert.ok(match([key],'масштаб +'));
  assert.ok(match(['Ctrl+NumpadAdd'],'Ctrl++'));assert.ok(match(['Ctrl+Shift+Equal'],'⌃+'));
  assert.equal(match(['Shift+Equal','Ctrl+KeyA'],'Ctrl++'),false);
  const keys=['Equal','Shift+Equal','Ctrl+Equal','Ctrl+Shift+Equal','Ctrl+NumpadAdd'];
  assert.deepEqual(shortcutSearchBindings(keys,'Увеличить','+'),['Shift+Equal','Ctrl+Shift+Equal','Ctrl+NumpadAdd']);
  assert.deepEqual(shortcutSearchBindings(keys,'Увеличить','Ctrl++'),['Ctrl+Shift+Equal','Ctrl+NumpadAdd']);
  assert.ok(match(['Ctrl+F1'],'ctrl+f1'));assert.ok(match(['Shift+Cmd+KeyK'],'⇧⌘K'));assert.ok(match([],'  '));
});
test('клавиши: модификаторы, физические знаки, Num и безопасная загрузка назначений',()=>{
  assert.equal(normalizeCombo('Cmd+Alt+Shift'),'Alt+Shift+Cmd');assert.equal(comboLabel('Ctrl+Shift'),'⌃⇧');
  assert.equal(comboLabel('BracketLeft'),'[');assert.notEqual(comboLabel('Numpad0'),comboLabel('Digit0'));
  assert.equal(menuAccelerator('Shift+Cmd+KeyK'),'Shift+Cmd+K');assert.equal(menuAccelerator('Ctrl+ArrowRight'),'Ctrl+Right');
  assert.equal(validCombo('Ctrl'),false);assert.equal(validCombo('Ctrl','modifier'),true);assert.equal(validCombo('KeyQ','modifier'),false);
  assert.equal(validCombo('Space','hold'),true);assert.equal(validCombo('KeyQ+KeyW'),false);assert.equal(validCombo('Cmd+garbage'),false);
  const settings=mergeSettings({keys:{'gesture.angle':['Shift+Ctrl'],'tool.line':[],'width.thinner':['KeyJ'],'bad':['unexpected']}});
  assert.deepEqual(settings.keys,{'gesture.angle':['Ctrl+Shift'],'tool.line':[],'width.thinner':['KeyJ']});
});
test('клавиши: конфликт команд и панорамирования; одинаковые модификаторы в разных инструментах разрешены',()=>{
  const a=new Actions();for(const d of GESTURES)a.register(d);
  a.register({id:'test',title:'Тест',keys:['KeyL'],run:()=>{}});
  a.register({id:'other',title:'Другой',keys:['KeyQ'],run:()=>{}});
  assert.deepEqual(a.conflicts('other','KeyL').map(d=>d.id),['test']);
  assert.deepEqual(a.conflicts('other','Space').map(d=>d.id),['gesture.pan']);
  assert.deepEqual(a.conflicts('gesture.angle','Shift'),[]);
  assert.ok(a.conflicts('gesture.grid','Shift').some(d=>d.id==='gesture.angle'));
  assert.deepEqual(a.conflicts('other','KeyL',{test:[]}),[]);
  assert.equal(a.handle(key('Space')),false,'удержание не запускается как команда');
});
test('клавиши: новые назначения толщины и цвета работают с модификаторами геометрии',()=>{
  const a=new Actions(),log:string[]=[];
  for(const [id,keys] of [['width',['KeyJ']],['next',['KeyT']],['previous',['Shift+KeyT']]] as const)a.register({id,title:id,keys:[...keys],run:()=>log.push(id)});
  assert.ok(a.handle(key('KeyJ',{ctrlKey:true}),()=>true,true));
  assert.ok(a.handle(key('KeyT',{ctrlKey:true,shiftKey:true}),()=>true,true));
  assert.deepEqual(log,['width','previous']);
  a.setOverrides({width:[]});assert.equal(a.handle(key('KeyJ',{ctrlKey:true}),()=>true,true),false);
  assert.equal(heldCombo('Ctrl+Shift',key('',{ctrlKey:true,shiftKey:true,altKey:true})),true);
  assert.equal(heldCombo('Ctrl+Shift',key('',{ctrlKey:true})),false);
  assert.equal(heldCombo('Backquote',key(''),new Set(['Space'])),false);
  assert.equal(heldCombo('Backquote',key(''),new Set(['Backquote'])),true);
});
test('новая схема не перекрывает пользовательские клавиши стандартными',()=>{
  const a=new Actions();for(const d of GESTURES)a.register(d);
  const saved={'gesture.ellipse':['Cmd']},result=a.preserveCustomBindings(saved);
  assert.deepEqual(result['gesture.ellipse'],['Cmd']);assert.deepEqual(result['gesture.select'],[]);
  assert.deepEqual(saved,{'gesture.ellipse':['Cmd']});
  for(const def of GESTURES)for(const key of def.keys)assert.deepEqual(a.conflicts(def.id,key),[],def.id);
});
