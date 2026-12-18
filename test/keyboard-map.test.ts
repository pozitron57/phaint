// Карта показывает назначения выбранного окна с учётом черновика и контекстов жестов.
import test from 'node:test';
import assert from 'node:assert/strict';
import {registerActions} from '../src/actions-list.ts';
import type { App } from '../src/app.ts';
import {Actions, comboLabel} from '../src/core/actions.ts';
import {currentLanguage, translator} from '../src/core/language.ts';
import {keycaps} from '../src/ui/keyboard-layout.ts';
import {keyboardLayers, toolGestures} from '../src/ui/keyboard-sheet.ts';

const actions=new Actions();
registerActions({actions} as App);
const defs=actions.list();
test('схема клавиатуры не подставляет стандартную клавишу поверх черновика',()=>{
  const layers=keyboardLayers(defs,{
    'tool.ellipse':['Shift+Cmd+KeyU','Ctrl+NumpadAdd'], 'tool.pen':[], 'tool.eraser':['KeyD'],
    'gesture.pan':['Ctrl+Alt'],'view.zoomIn':['Equal'],
  });
  const plain=layers.get('')!;
  assert.equal(plain.get('KeyD'),'tool.eraser');
  assert.equal(plain.has('KeyO'),false);
  assert.equal(plain.has('Space'),false);
  assert.equal(layers.get('Shift+Cmd')?.get('KeyU'),'tool.ellipse');
  assert.equal(layers.get('Ctrl')?.get('NumpadAdd'),'tool.ellipse');
  assert(!layers.get('Shift+Cmd')?.has('KeyE'));
  assert(![...layers.values()].some(layer=>[...layer.values()].includes('tool.pen')));
  assert.deepEqual(actions.keysOf('tool.ellipse'),['KeyO']);
});
test('у каждого жеста есть контекст, одинаковые модификаторы в разных инструментах не смешиваются',()=>{
  const gestures=(id:string)=>toolGestures('tool.'+id,defs).map(d=>d.id);
  const all=defs.filter(d=>d.group==='tools').flatMap(d=>toolGestures(d.id,defs));
  for(const g of defs.filter(d=>d.contexts))assert.ok(all.includes(g),g.id);
  assert.deepEqual(gestures('arrowBoth'),gestures('arrow'));
  assert(!gestures('selectBox').includes('gesture.bezier'));
  assert(!gestures('space').includes('gesture.select'));
  assert(!gestures('rectangle').includes('gesture.ellipse'));
  assert(gestures('ellipse').includes('gesture.ellipse'));
  assert(gestures('rectangle').includes('gesture.square'));
  for(const id of ['gesture.angle','gesture.bezier','gesture.resizeCenter','gesture.nudgeFast'])assert(gestures('select').includes(id));
});
test('предпросмотр переводит названия без смены языка приложения и экранирует подписи',()=>{
  const original=currentLanguage(),lang=original==='ru'?'en':'ru',preview=new Actions(),t=translator(lang);
  registerActions({actions} as App,preview,t);
  assert.equal(preview.list().find(d=>d.id==='tool.pen')!.title,t('action.tool.pen'));
  assert.equal(currentLanguage(),original);
  assert.equal(comboLabel('Shift+Space',t),'⇧'+t('actions.space'));
  const caps=keycaps(new Map([['KeyQ','new.action']]),t,16,new Map([['new.action','<&>']]));
  assert.match(caps.join(''),/&lt;&amp;&gt;/);
});
