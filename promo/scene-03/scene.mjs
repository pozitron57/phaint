import { check } from '../input.mjs';
import { glyphs } from '../scene-02/handwriting.mjs';

// Движение и нажим обычной ручки. Последняя точка «o» возвращает кончик к месту замыкания.
const temperature = [
  [[1,5,1.3],[6,4,3.8],[16,3,4.2],[26,2,3.4],[30,3,1.3]],
  [[17,3,1.7],[16,9,3.8],[14,17,4.4],[12,26,4.1],[12,31,1.3]],
  [[35,13,1.2],[41,12.5,3.2],[48,12,3.3],[52,12,1.3]],
  [[34,20,1.2],[40,19.5,3.3],[47,19,3.4],[51,19,1.2]],
  [[76,13,1.3],[74,11,3.3],[70,11.2,3.8],[66,14,4],[62.5,19,4.2],[61,24,4.3],[62,28,4.1],[65,29.3,3.8],[70,28,3.5],[74,25,1.2]],
  [[92,13.3,1.2],[89,10.8,3.2],[85,11.7,3.9],[81.5,15,4],[79,21,4.2],[79,26.5,4.1],[81,29,3.8],[85,28.5,3.6],[89,24.5,3.6],[92,18.5,3.5],[92.3,14,3.1],[90,12,2],[87,12.8,1.1]],
  [[97,29,1.4],[100,20,4],[101.5,12,3.8],[100,17,3.6],[98.6,24,3.6],[104,17,3.8],[109.5,12,3.9],[112.5,11.8,3.8],[113.8,15.2,4.1],[111.8,22,4.1],[111,27,3.7],[112.7,28.6,3],[116,26.5,1.1]],
  [[134,13,1.2],[131.5,11.5,3.3],[127.5,12,3.6],[124,14,3.9],[122.5,17,4],[124,19.5,3.7],[128,21,3.6],[130.7,23.5,3.8],[130,26.5,4.1],[126.5,29,3.9],[121.5,29.5,3.6],[119,27.5,1.1]],
  [[148,4,1.3],[146,10,3.6],[143,18,4.1],[141.5,24.4,4.2],[142,28,3.9],[144,29.3,3.6],[148,28.5,3.3],[151,26,1.2]],
  [[136.8,15,1.1],[142,14.4,3],[148.5,13.7,3.1],[153,13.4,1.2]],
];

function box(objects) {
  return {
    left: Math.min(...objects.map(o => o.bbox.minX)), right: Math.max(...objects.map(o => o.bbox.maxX)),
    top: Math.min(...objects.map(o => o.bbox.minY)), bottom: Math.max(...objects.map(o => o.bbox.maxY)),
  };
}

function widest(objects) {
  let width = 0;
  for (const o of objects)
    for (let i = 2; i < o.pts.length; i += 3) width = Math.max(width, o.pts[i]);
  return width;
}

export async function sceneThree(take) {
  const {app} = take, original = [...app.doc.values()];
  const p = original.filter(o => o.groups?.includes('letter-P'));
  check(p.length === 2, 'Оба штриха исходной заглавной P');
  const untouched = original.filter(o => !p.includes(o));
  const last = () => [...app.doc.values()].at(-1);
  const tool = (code, id, label) => {
    take.key('Key' + code, code, label);
    check(app.tool.id === id, 'Выбор инструмента ' + code);
  };
  const color = (code, name, close = 'KeyN') => {
    take.key('Key' + code, code + (close === 'KeyN' ? ' → N' : ' → Esc'), name);
    take.keyEvent('keydown', close); take.keyEvent('keyup', close);
  };
  async function width(key, count, label, first = 8, repeat = 3) {
    take.cue(key, label);
    for (let i = 0; i < count; i++) {
      take.keyEvent('keydown', key, {}, i > 0);
      await take.frame(i ? repeat : first);
    }
    take.keyEvent('keyup', key);
  }
  async function write(points, origin, scale, duration, approach) {
    const [x,y] = points[0];
    await take.travel([origin[0] + x * scale, origin[1] + y * scale], approach);
    const obj = await take.writeStroke(points, origin, scale, duration);
    check(obj.kind === 'stroke' && !obj.shape && obj.nibAngle === undefined, 'Подпись обычной ручкой');
  }

  await take.mark('start'); await take.frame(12);
  tool('C','coordinates','Оси давления и объёма'); await take.frame(26);
  color('Q','Синие оси'); await take.frame(19);
  await take.gesture([403,244],[998,641],24,41,7);
  const axes = last();
  check(axes.shape.kind === 'coordinates' && axes.ox === 400 && axes.oy === 640 &&
    axes.shape.length === 600 && axes.shape.height === -400 && axes.shape.headType === 'filled', 'Привязка осей PV');
  await take.frame(16);

  tool('X','select','Выбрать P из надписи'); await take.frame(21);
  const grip = [349,195];
  await take.tap(grip,34,6);
  check(app.selection.objects.length === 2 && p.every(o => app.selection.objects.includes(o)), 'Один выбор обеих частей P');
  await take.mark('pick-p'); await take.frame(12);
  const b = box(p), cx = 341, cy = 241;
  const dx = cx - (b.left + b.right) / 2, dy = cy - (b.top + b.bottom) / 2;
  take.gestureCue('Перетащить P к вертикальной оси');
  await take.gesture(grip,[grip[0] + dx,grip[1] + dy],0,46);
  check(p.every(o => Math.abs(app.doc.get(o.id).ox - o.ox - dx) < .1 &&
    Math.abs(app.doc.get(o.id).oy - o.oy - dy) < .1), 'Перенесены исходные штрихи P');

  const moved = box(app.selection.objects), ratio = .265;
  take.cue('Ctrl + угол','Уменьшить P от центра');
  take.modifiers = {ctrlKey:true}; take.keyEvent('keydown','ControlLeft');
  await take.gesture([moved.right,moved.bottom],[cx + (moved.right-cx)*ratio, cy + (moved.bottom-cy)*ratio],16,31,6);
  take.modifiers = {}; take.keyEvent('keyup','ControlLeft');
  await width('F1',10,'Тоньше · буква P',8,2);
  color('Q','Синий для P','Escape'); await take.frame(18);
  const small = box(p.map(o => app.doc.get(o.id)));
  check(small.right < axes.ox && small.right-small.left < 87 && Math.abs((small.top+small.bottom)/2-cy) < 6,
    'Уменьшенная P стоит у оси давления');
  await take.mark('p-on-axis');

  tool('D','pen','Ручка · объём V'); await take.frame(21);
  await write(glyphs.v0[0],[1017,627],1.27,24,26);
  await write(glyphs.zero[0],[373,645],.78,19,18);

  tool('H','hyperbola','Гипербола · изотерма'); await take.frame(24);
  await width('F2',5,'Толщина изотермы',7,2);
  // При V от 24 до 384 единиц обе физические оси — точные асимптоты, PV = 9216.
  take.cue('⌥ + жест','Начать между узлами сетки');
  take.modifiers = {altKey:true}; take.keyEvent('keydown','AltLeft');
  await take.gesture([424,256],[784,616],24,63,8);
  take.modifiers = {}; take.keyEvent('keyup','AltLeft');
  const curve = last();
  check(curve.shape.kind === 'hyperbola' && curve.shape.length === 360, 'Симметричная ветвь гиперболы');
  for (let i=0; i<curve.pts.length; i+=3) {
    const volume=curve.ox+curve.pts[i]-axes.ox, pressure=axes.oy-curve.oy-curve.pts[i+1];
    check(volume>0 && pressure>0 && Math.abs(volume*pressure-9216)<.02, 'Постоянство PV на всей дуге');
  }
  await take.mark('hyperbola'); await take.frame(21);
  tool('D','pen','Ручка · T = const'); await take.frame(21);
  const durations = [10,12,7,7,15,19,22,16,14,7];
  for (const [i,points] of temperature.entries())
    await write(points,[665,550],1.16,durations[i],i ? 4 : 16);
  await take.travel([885,547],16); take.hud.hidden = true;
  await take.mark('drawing'); await take.frame(56);

  tool('X','select','Выделить график рамкой'); await take.frame(25);
  const corner = [1066,679];
  await take.travel([266,202],27); take.pointer('pointerdown',take.position); await take.frame(6);
  await take.travel(corner,47,true); await take.mark('marquee'); await take.frame(18);
  take.pointer('pointerup',corner); await take.frame(17);
  const graphIds = new Set([...app.doc.values()].filter(o => !untouched.includes(o)).map(o => o.id));
  check(graphIds.size === 16 && app.selection.objects.length === graphIds.size &&
    app.selection.objects.every(o => graphIds.has(o.id)), 'Рамка захватывает весь PV-график и только его');
  color('E','Красный для всего графика'); await take.frame(16);
  check(app.selection.objects.every(o => o.color === '#c9514e'), 'Все штрихи стали красными');
  // После показа рамки убираем из кадра только слой её ручек. Сам холст и ввод остаются настоящими.
  take.live.style.opacity = '0';
  await take.travel([1112,674],12); take.hud.hidden = true;
  const graph = await take.snapshot();
  await take.mark('red'); await take.frame(58);

  take.cue('F1','Удерживать · тоньше');
  let repeats = 0;
  while (widest(app.selection.objects) > .30001) {
    take.keyEvent('keydown','F1',{},repeats>0);
    await take.frame(repeats === 0 ? 21 : repeats < 9 ? 7 : repeats < 19 ? 5 : 3);
    repeats++;
    if (repeats === 10) await take.mark('thinner');
    check(repeats < 80, 'Достигнут минимум толщины');
  }
  take.keyEvent('keyup','F1');
  await take.mark('hairline'); await take.frame(21);

  take.cue('⇧ ↓','Сдвинуть тонкий контур за край');
  take.keyEvent('keydown','ShiftRight',{shiftKey:true});
  let shifts = 0;
  while (box(app.selection.objects).top < innerHeight+2) {
    take.keyEvent('keydown','ArrowDown',{shiftKey:true},shifts>0);
    await take.frame(shifts++ ? 2 : 8);
    check(shifts < 15, 'Выбранный график ушёл за край');
  }
  take.keyEvent('keyup','ArrowDown',{shiftKey:true}); take.keyEvent('keyup','ShiftRight');
  check(app.selection.objects.length === graphIds.size, 'За краем график всё ещё выделен');
  await take.mark('out-of-view'); await take.frame(19);
  take.key('Backspace','⌫','Удалить график');
  take.live.style.opacity = '';
  check(app.selection.objects.length === 0 && app.doc.size === untouched.length &&
    untouched.every(o => app.doc.get(o.id) === o), 'Удалён только PV-график вместе с заглавной P');
  await take.mark('delete'); await take.frame(36);
  take.hud.hidden = true; await take.frame(42); await take.mark('exit');
  return {graph,end:await take.snapshot(),graphObjects:graphIds.size,repeats,shifts};
}
