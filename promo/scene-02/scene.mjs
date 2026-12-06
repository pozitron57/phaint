// Бросок с высоты h. В координатах холста y направлена вниз, в нарисованных осях — вверх.
import { check } from '../input.mjs';

import { glyphs } from './handwriting.mjs';

export async function sceneTwo(take, title) {
  const app=take.app, last=()=>[...app.doc.values()].at(-1);
  const titleIds=new Set([...app.doc.values()].map(o=>o.id));
  const tool=(code,id,keys,label)=>{take.key(code,keys,label);check(app.tool.id===id,'Инструмент '+keys);};
  async function thickness(count) {
    take.cue('F2','Увеличить толщину');
    for(let i=0;i<count;i++){take.keyEvent('keydown','F2',{},i>0);await take.frame(i?3:7);}
    take.keyEvent('keyup','F2'); await take.frame(10);
  }
  async function label(name,position,scale,durations,approach) {
    // Сохраняем нажим образца, чуть облегчая подписи у стрелок.
    const weight={v0:1.588,y:1.524,x:1.365,zero:1.467}[name];
    for(const [i,points] of glyphs[name].entries()) {
      await take.travel([position[0]+scale*points[0][0],position[1]+scale*points[0][1]],i?6:approach);
      const stroke=await take.writeStroke(points,position,scale,durations[i],weight);
      check(stroke.kind==='stroke' && !stroke.shape && stroke.nibAngle===undefined,'Обычная ручка для подписи '+name);
    }
  }

  await take.mark('scene-02-start'); await take.frame(20);
  take.cue('Пробел','Сдвиг холста');
  take.pointer('pointermove',take.position);
  take.keyEvent('keydown','Space');
  await take.travel([take.position[0],take.position[1]-(360-app.view.toWorld(640,360).y)],45);
  take.keyEvent('keyup','Space');
  check(app.view.toWorld(640,360).y===360,'Надпись освобождает место для графика');
  await take.frame(10);
  tool('KeyC','coordinates','C','Координаты'); await take.frame(24);
  take.keyEvent('keydown','KeyN'); take.keyEvent('keyup','KeyN');
  take.key('KeyB','B','Настройки координат'); await take.mark('menu-open'); await take.frame(36);
  await thickness(5);
  const triangle=app.panels.brush.el.querySelector('[data-choice="panel.shape"] [data-value="filled"]');
  check(app.settings.coordinates.headType==='open','Исходный наконечник координат');
  await take.panelControl(triangle);
  check(app.tool.id==='coordinates' && app.settings.coordinates.headType==='filled','Настроены именно координаты');
  await take.travel([375,252],15);
  await take.mark('menu-read'); await take.frame(196);
  take.key('KeyN','N','Скрыть меню'); await take.mark('menu-closed'); await take.frame(12);
  await take.frame(18);
  await take.travel([328,247],22); take.pointer('pointerdown',take.position); await take.frame(10);
  await take.travel([995,635],49,true); await take.frame(7);
  await take.travel([1017,635],13,true); await take.frame(7);
  await take.travel([1034,635],12,true); await take.mark('axes-snap'); await take.frame(15);
  take.pointer('pointerup',take.position); await take.frame(15);
  const axes=last();
  check(axes.shape.kind==='coordinates' && axes.shape.headType==='filled' && axes.ox===320 && axes.oy===640 && axes.shape.length===720 && axes.shape.height===-400,'Привязка осей');

  tool('KeyP','parabola','P','Парабола'); await take.frame(22); await thickness(5);
  await take.gesture([325,484],[960,640],22,51);
  const count=app.doc.size;
  await take.travel([640,360],18); take.pointer('pointerdown',take.position); await take.frame(9);
  await take.travel([640,431],28,true); await take.mark('low-bend'); await take.frame(15);
  await take.travel([640,302],36,true); await take.mark('high-bend'); await take.frame(18);
  await take.travel([640,360],28,true); await take.frame(15);
  check(app.doc.size===count && app.tool.pending,'Изгиб показывается до отрыва');
  take.pointer('pointerup',take.position); await take.frame(16);
  const arc=last();
  check(app.doc.size===count+1 && arc.ox===320 && arc.oy===480 && arc.shape.length===640 && arc.shape.height===160 && arc.shape.bend===-200,'Парабола по образцу');

  tool('KeyA','arrow','A','Стрелочка'); await take.frame(23);
  await take.travel([327,486],16); take.pointer('pointerdown',take.position); await take.frame(8);
  await take.travel([473,305],29,true); await take.frame(6); await take.travel([485,286],17,true);
  await take.mark('velocity-snap'); await take.frame(13); take.pointer('pointerup',take.position); await take.frame(9);
  const velocity=last();
  check(velocity.shape.headType==='filled' && velocity.ox===320 && velocity.oy===480 && velocity.shape.length===160 && velocity.shape.height===-200,'Стрелка четыре клетки вправо, пять вверх');
  tool('KeyD','pen','D','Ручка'); await take.frame(20); await thickness(8);
  await label('v0',[372,300],1.40,[22,15],12);

  tool('KeyL','line','L','Прямая'); await take.frame(18);
  take.key('Digit3','3','Точечная линия'); await take.frame(20); await thickness(4);
  await take.gesture([323,482],[480,481],13,27);
  const horizontal=last();
  await take.gesture([481,481],[482,282],9,31);
  const vertical=last();
  check(horizontal.dash?.dots && horizontal.ox===320 && horizontal.oy===480 && horizontal.shape.length===160 && horizontal.shape.height===0 &&
    vertical.dash?.dots && vertical.ox===480 && vertical.oy===480 && vertical.shape.length===0 && vertical.shape.height===-200,'Нижняя и правая точечные стороны');
  await take.mark('projections');

  tool('KeyD','pen','D','Ручка'); await take.frame(19);
  take.key('Digit1','1','Сплошной штрих'); await take.frame(15);
  await label('y',[269,232],1.08,[25],17);
  await label('x',[1063,632],1.30,[16,14],24);
  await label('zero',[281,636],1.02,[22],18);
  await take.mark('labels');

  tool('KeyX','select','X','Выделение'); await take.frame(20);
  const original=app.doc.get(title.h);
  const j=3*Math.floor(original.pts.length/3*.49);
  const p=[original.ox+original.pts[j],original.oy+original.pts[j+1]];
  await take.tap(p,26,6);
  check(app.selection.objects.length===1 && app.selection.selected.id===title.h,'Выбор исходной h');
  await take.frame(13); await take.mark('pick-h');
  const dx=290-original.bbox.maxX,dy=510-original.bbox.maxY;
  const dest=[p[0]+dx,p[1]+dy];
  await take.gesture(p,dest,0,43);
  const moved=app.doc.get(title.h);
  check(Math.abs(moved.ox-original.ox-dx)<.05 && Math.abs(moved.oy-original.oy-dy)<.05,'Перенос той же h');
  const b=moved.bbox, k=82/(b.maxY-b.minY);
  take.cue('⇧','Свободный размер');
  take.modifiers={shiftKey:true}; take.keyEvent('keydown','ShiftLeft');
  await take.gesture([b.minX,b.minY],[b.maxX-(b.maxX-b.minX)*k*.58,b.maxY-(b.maxY-b.minY)*k],19,37,8);
  take.modifiers={}; take.keyEvent('keyup','ShiftLeft');
  const small=app.doc.get(title.h);
  check(Math.abs(small.bbox.maxY-small.bbox.minY-82)<5 && small.bbox.maxX-small.bbox.minX<64,'Размер метки h');
  await take.mark('resize-h'); await take.frame(14);
  take.color('Q','Синий цвет','Escape'); await take.frame(18);
  tool('KeyL','line','L','Прямая');
  await take.travel([arc.ox,arc.oy],16);
  take.pointer('pointerdown',take.position); await take.frame(4);
  // Начало засечки уже на узле. Alt освобождает только её наружный конец.
  take.cue('⌥','Без привязки к сетке');
  take.modifiers={altKey:true}; take.keyEvent('keydown','AltLeft');
  await take.travel([arc.ox-16,arc.oy],13,true);
  take.pointer('pointerup',take.position);
  take.modifiers={}; take.keyEvent('keyup','AltLeft'); await take.frame(5);
  const tick=last();
  check(tick.shape.kind==='line'&&!tick.dash&&tick.color===axes.color&&tick.ox===axes.ox&&tick.oy===arc.oy&&
    tick.shape.height===0&&tick.shape.length===-16&&tick.ox+tick.shape.length>small.bbox.maxX,'Засечка между h и осью');
  await take.mark('height-tick');
  await take.travel([207,420],12); take.hud.hidden=true;
  const graph=await take.snapshot();
  await take.mark('drawing'); await take.frame(33);

  tool('KeyX','select','X','Выделение');
  await take.travel([185,191],14); take.pointer('pointerdown',take.position); await take.frame(7);
  await take.travel([1112,684],49,true); await take.mark('marquee'); await take.frame(22);
  take.pointer('pointerup',take.position); await take.frame(20);
  const expected=[...app.doc.values()].filter(o=>!titleIds.has(o.id)||o.id===title.h);
  check(app.selection.objects.length===expected.length && expected.every(o=>app.selection.objects.some(item=>item.id===o.id)),
    'Рамка графика: выбраны '+app.selection.objects.map(o=>o.id)+'; нужны '+expected.map(o=>o.id));
  const before=app.currentColor;
  take.color('Tab','Следующий цвет'); await take.frame(31); await take.mark('color');
  check(app.currentColor!==before && app.selection.objects.every(o=>o.color===app.currentColor),'Один цвет для всего графика');
  const rest=[...app.doc.values()].filter(o=>!expected.some(e=>e.id===o.id));
  const view=app.view.version;
  take.cue('⇧ →','Сдвиг выделения вправо');
  take.keyEvent('keydown','ShiftRight',{shiftKey:true});
  let repeats=0;
  while (Math.min(...app.selection.objects.map(o=>o.bbox.minX))<innerWidth+28) {
    take.keyEvent('keydown','ArrowRight',{shiftKey:true},repeats>0);
    await take.frame(repeats++?4:24); check(repeats<40,'График должен уйти вправо');
  }
  take.keyEvent('keyup','ArrowRight',{shiftKey:true}); take.keyEvent('keyup','ShiftRight');
  check(app.view.version===view && rest.every(o=>app.doc.get(o.id)===o),'Сдвигается только выделенный график');
  await take.frame(23); take.hud.hidden=true; await take.frame(18); await take.mark('exit');
  return {graph,end:await take.snapshot(),objects:expected.length,repeats};
}
