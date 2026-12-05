// Бросок с высоты h. В координатах холста y направлена вниз, в нарисованных осях — вверх.
import { check } from '../input.mjs';

const hand = {
  v: 'M0 5 Q3 -1 5 1 C8 3 6 16 7 19 C12 16 19 5 20 1 Q21 -1 19 0',
  zero: 'M10 2 C6 -3 0 8 1 17 C2 25 11 22 15 13 C18 6 16 -1 10 2',
  x1: 'M0 2 C3 -1 6 2 10 10 Q16 22 20 17',
  x2: 'M19 0 Q16 0 10 9 L1 20',
  y: 'M0 3 C-1 8 0 16 4 17 C10 18 17 6 20 0 C16 15 12 30 5 34 C-1 37 -4 32 0 29',
};

export async function sceneTwo(take, title) {
  const app=take.app, last=()=>[...app.doc.values()].at(-1);
  const titleIds=new Set([...app.doc.values()].map(o=>o.id));
  const tool=(code,id,keys,label)=>{take.key(code,keys,label);check(app.tool.id===id,'Инструмент '+keys);};
  const pickStyle=(code,keys,label,pattern)=>{take.key(code,keys,label);check(app.linePattern===pattern,'Стиль '+pattern);};
  const label=async(d,p,scale,duration,approach)=>{
    const axis=take.axis(d),first=axis.getPointAtLength(0);
    await take.travel([p[0]+scale*first.x,p[1]+scale*first.y],approach);
    const stroke=await take.write(d,p,scale,duration,(_d,_l,_down,u)=>.53+.15*Math.sin(Math.PI*u));
    check(stroke.kind==='stroke' && !stroke.shape && stroke.nibAngle===undefined,'Обычная ручка для подписи');
  };
  await take.mark('scene-02-start'); await take.frame(12);
  tool('KeyC','coordinates','C','Координаты'); await take.frame(29);
  await take.travel([360,265],21); take.pointer('pointerdown',take.position); await take.frame(10);
  await take.travel([986,601],54,true); await take.frame(7);
  await take.travel([1005,601],13,true); await take.frame(7);
  await take.travel([1014,601],12,true); await take.mark('axes-snap'); await take.frame(14);
  take.pointer('pointerup',take.position); await take.frame(15);
  const axes=last();
  check(axes.shape.kind==='coordinates' && axes.ox===352 && axes.oy===608 && axes.shape.length===672 && axes.shape.height===-352,'Привязка наконечников координат');

  tool('KeyP','parabola','P','Парабола · начало и конец'); await take.frame(24);
  await take.gesture([357,484],[928,608],22,51);
  const count=app.doc.size;
  take.gestureCue('Второй жест · изгиб');
  await take.travel([640,368],18); take.pointer('pointerdown',take.position); await take.frame(9);
  await take.travel([640,432],28,true); await take.mark('low-bend'); await take.frame(15);
  await take.travel([640,309],36,true); await take.mark('high-bend'); await take.frame(18);
  await take.travel([640,368],27,true); await take.frame(15);
  check(app.doc.size===count && app.tool.pending,'Изгиб показывается до отрыва');
  take.pointer('pointerup',take.position); await take.frame(18);
  const arc=last();
  check(app.doc.size===count+1 && arc.ox===352 && arc.oy===480 && arc.shape.length===576 && arc.shape.height===128 && arc.shape.bend===-176,'Парабола от h до нуля');

  tool('KeyA','arrow','A','Начальная скорость'); await take.frame(22);
  take.key('KeyE','E','Красный'); await take.frame(17);
  await take.travel([359,486],16); take.pointer('pointerdown',take.position); await take.frame(9);
  await take.travel([466,365],29,true); await take.travel([487,359],17,true);
  await take.mark('velocity-snap'); await take.frame(13); take.pointer('pointerup',take.position); await take.frame(9);
  const velocity=last();
  check(velocity.ox===352 && velocity.oy===480 && velocity.shape.length===128 && velocity.shape.height===-128,'Привязка начальной скорости');
  check((arc.shape.height+4*arc.shape.bend)/arc.shape.length===velocity.shape.height/velocity.shape.length,'Скорость направлена по касательной');
  tool('KeyD','pen','D','Ручка · подпись v₀'); await take.frame(23);
  await label(hand.v,[490,320],1.22,17,10); await label(hand.zero,[516,338],.64,13,5);

  tool('KeyL','line','L','Прямая'); await take.frame(16);
  pickStyle('Digit3','3','Точки · линии проекций','dots'); await take.frame(23);
  await take.gesture([484,355],[355,352],10,28);
  check(last().dash?.dots,'Горизонтальный пунктир');
  await take.gesture([482,356],[482,480],12,29);
  check(last().dash?.dots,'Вертикальный пунктир');
  pickStyle('Digit1','1','Сплошная линия','solid'); await take.frame(19);
  tool('KeyA','arrow','A','Стрелки проекций'); await take.frame(19);
  await take.gesture([357,481],[484,483],12,28);
  const vx=last(); await take.gesture([355,484],[354,356],13,27);
  const vy=last(); check(vx.shape.length===128 && vx.shape.height===0 && vy.shape.length===0 && vy.shape.height===-128 && !vx.dash && !vy.dash,'Обе составляющие скорости');
  await take.mark('projections');

  tool('KeyD','pen','D','Ручка · подписи осей'); await take.frame(19);
  take.key('KeyQ','Q','Синий'); await take.frame(15);
  await label(hand.y,[319,236],1.00,27,17);
  await label(hand.x1,[1039,598],1.04,17,24); await label(hand.x2,[1039,598],1.04,14,3);
  await label(hand.zero,[323,617],1.0,22,18);
  await take.mark('labels');

  tool('KeyX','select','X','Выбрать h в надписи'); await take.frame(20);
  const original=app.doc.get(title.h);
  const j=3*Math.floor(original.pts.length/3*.49);
  const p=[original.ox+original.pts[j],original.oy+original.pts[j+1]];
  await take.tap(p,26,6);
  check(app.selection.objects.length===1 && app.selection.selected.id===title.h,'Выбор исходной h');
  await take.frame(13); await take.mark('pick-h');
  take.gestureCue('Перетащить h к оси');
  const dx=338-original.bbox.maxX,dy=498-original.bbox.maxY;
  const dest=[p[0]+dx,p[1]+dy];
  await take.gesture(p,dest,0,43);
  const moved=app.doc.get(title.h);
  check(Math.abs(moved.ox-original.ox-dx)<.05 && Math.abs(moved.oy-original.oy-dy)<.05,'Перенос той же h');
  // Настройка доступна в панели X и позволяет уменьшить толщину вместе с буквой.
  take.key('KeyB','B','Параметры выделения'); await take.frame(20);
  const box=[...app.panels.brush.el.querySelectorAll('label')].find(e=>e.textContent.includes('Сохранять толщину линий'))?.querySelector('input');
  check(box?.checked,'Флажок толщины в панели X');
  const rect=box.getBoundingClientRect(), checkbox=[rect.x+rect.width/2,rect.y+rect.height/2];
  await take.travel(checkbox,16); take.gestureCue('Масштабировать толщину');
  take.contact=true; await take.frame(5); box.click(); take.contact=false; box.blur(); await take.frame(16);
  check(!app.settings.selection.keepWidth,'Настройка толщины');
  take.key('KeyB','B','Закрыть параметры'); await take.frame(10);
  const b=moved.bbox, k=39/(b.maxY-b.minY);
  take.gestureCue('Потянуть за угол рамки');
  await take.gesture([b.minX,b.minY],[b.maxX-(b.maxX-b.minX)*k,b.maxY-(b.maxY-b.minY)*k],19,37,8);
  const small=app.doc.get(title.h);
  check(small.bbox.maxY-small.bbox.minY<44 && small.bbox.maxY-small.bbox.minY>32,'Размер метки h');
  await take.mark('resize-h'); await take.frame(14);
  take.key('Escape','Esc','Снять выделение'); await take.frame(13);

  take.gestureCue('Обвести весь график рамкой');
  await take.travel([284,218],14); take.pointer('pointerdown',take.position); await take.frame(7);
  await take.travel([1088,663],49,true); await take.mark('marquee'); await take.frame(22);
  take.pointer('pointerup',take.position); await take.frame(20);
  const expected=[...app.doc.values()].filter(o=>!titleIds.has(o.id)||o.id===title.h);
  check(app.selection.objects.length===expected.length && expected.every(o=>app.selection.objects.some(item=>item.id===o.id)),'Рамка охватывает только график и h');
  const before=app.currentColor;
  take.key('Tab','Tab','Сменить цвет графика'); await take.frame(31); await take.mark('color');
  check(app.currentColor!==before && app.selection.objects.every(o=>o.color===app.currentColor),'Один цвет для всего графика');
  const graph=await take.snapshot();
  const rest=[...app.doc.values()].filter(o=>!expected.some(e=>e.id===o.id));
  const view=app.view.version;
  take.cue('⇧ →','Удерживать · сдвинуть график');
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
