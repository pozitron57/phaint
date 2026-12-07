import { check } from '../input.mjs';
import { handwriting } from './handwriting.mjs';

// Одна клетка исходного SVG занимает 30 единиц, одна клетка съёмочного холста — 40.
const cell = 40, scale = cell / 30;
const origin = [320, 640], width = 12*cell, height = 11*cell;
const at = (volume,pressure) => [origin[0]+volume,origin[1]-pressure];
const finalDiagonal = 218.85421246*scale; // Жёлтая ручка красной изотермы в phaint-pv2.svg.
const blue = '#315ca8', green = '#79ad65', red = '#c9514e';

function bounds(objects) {
  return {
    left: Math.min(...objects.map(o => o.bbox.minX)), right: Math.max(...objects.map(o => o.bbox.maxX)),
    top: Math.min(...objects.map(o => o.bbox.minY)), bottom: Math.max(...objects.map(o => o.bbox.maxY)),
  };
}

export async function sceneThree(take) {
  const {app} = take, original = [...app.doc.values()];
  const letter = original.filter(o => o.groups?.includes('letter-P'));
  check(letter.length === 2, 'Оба штриха заглавной P');
  const graphIds = new Set(letter.map(o => o.id));
  const movements = {};
  const tool = (code,id,label) => {
    take.key('Key'+code,code,label);
    check(app.tool.id === id,'Выбор инструмента '+code);
  };
  const addFigure = () => {
    const o = [...app.doc.values()].at(-1);
    graphIds.add(o.id);
    return o;
  };
  async function write(name,durations,approach,dx=0,dy=0) {
    movements[name]=[];
    for(const [i,{at,points}] of handwriting[name].entries()) {
      const offset=[origin[0]+at[0]*scale+dx,origin[1]+at[1]*scale+dy];
      await take.travel([offset[0]+points[0][0]*scale,offset[1]+points[0][1]*scale],i?6:approach);
      const o=await take.writeStroke(points,offset,scale,durations[i],scale);
      check(o.kind==='stroke' && !o.shape && o.nibAngle===undefined && o.color===app.currentColor,'Ручка для '+name);
      movements[name].push(o.id); graphIds.add(o.id);
    }
  }
  // До касания двигаем только перо над холстом. Бледную ветвь строит сам инструмент H.
  async function aim(fromTop,start) {
    const count=app.doc.size, name=fromTop?'green':'red';
    take.cue('⌥','Без привязки к сетке');
    take.modifiers={altKey:true}; take.keyEvent('keydown','AltLeft');
    // Две примерки вместе с остановками занимают на два музыкальных такта больше.
    const path=fromTop ? [
      [66,at(414,243),at(174,75)],
      [52,at(194,191),at(246,276)],
      [56,at(87,332),start],
    ] : [
      [38,at(478,30),at(458,23)],
      [32,at(461,45),at(473,56)],
      [24,at(480,51),start],
    ];
    const settle=fromTop?17:15;
    take.hideAt=take.total+path.reduce((sum,[frames])=>sum+frames,settle);
    for(const [index,[frames,via,to]] of path.entries()) {
      const from=take.position;
      for(let i=1;i<=frames;i++) {
        const t=i/frames, u=t*t*(3-2*t), v=1-u;
        take.pointer('pointermove',from.map((x,j)=>v*v*x+2*u*v*via[j]+u*u*to[j]),0);
        check(!take.contact && app.input.hoverPoint?.alt && app.input.held('gesture.grid') &&
          app.doc.size===count,'Свободная примерка без касания и без новых объектов');
        await take.frame();
      }
      if(index<2)await take.mark(name+(index===0?'-low':'-high'));
    }
    await take.mark(name+'-preview'); await take.frame(settle);
    // Обе точки точно на узлах. При отпускании Alt подсказка остаётся на том же месте.
    take.modifiers={}; take.keyEvent('keyup','AltLeft');
  }
  // Ведём перо по обеим ветвям навстречу друг другу. Равномерное движение вдоль
  // V − p позволяет пройти и крутой, и пологий участок без скачка у асимптоты.
  async function isotherm(color,frames) {
    check(app.tool.axes && app.curveAxesId===axes.id,'H использует созданные оси C');
    const fromTop=color===green, k=fromTop?2*cell*height:cell*width;
    const top=k/height-height, right=width-k/width;
    const start=fromTop?at(2*cell,height):at(width,cell);
    await aim(fromTop,start);
    take.pointer('pointerdown',start); await take.frame(6);
    for(let i=1;i<=frames;i++) {
      const t=i/frames, u=t*t*(3-2*t);
      const s=top+(right-top)*(fromTop?u:1-u), r=Math.sqrt(s*s+4*k);
      take.pointer('pointermove',at((r+s)/2,(r-s)/2));
      if(i===Math.round(frames/2))await take.mark(fromTop?'green-arc':'red-arc');
      await take.frame();
    }
    take.pointer('pointerup',take.position);
    const o=addFigure();
    check(o.color===color && o.shape?.kind==='hyperbola' && o.shape.pv &&
      o.ox===axes.ox && o.oy===axes.oy && Math.abs(o.shape.pv.diagonal**2-k)<.01 &&
      Math.abs(o.pts[2]-axes.pts[2])<.001,'Изотерма на общих осях с заданным pV');
    checkLimits(o);
    return o;
  }
  function checkLimits(o) {
    const {diagonal,start,end}=o.shape.pv;
    check(Math.abs(diagonal/Math.min(start,end)-height)<.01 &&
      Math.abs(diagonal*Math.max(start,end)-width)<.01,'Фиксированы высота и правая граница изотермы');
  }
  async function clear() {
    take.key('Escape','Esc','Снять выделение');
    check(!app.selection.objects.length,'Выделение снято'); await take.frame(8);
  }

  await take.mark('start'); await take.frame(12);
  tool('C','coordinates','Координаты'); await take.frame(25);
  take.color('Q','Синий цвет'); await take.frame(17);
  await take.gesture(at(3,height-3),at(width-2,-2),25,43,8);
  const axes=addFigure();
  check(axes.shape.kind==='coordinates' && axes.ox===origin[0] && axes.oy===origin[1] &&
    axes.shape.length===width && axes.shape.height===-height && axes.shape.headType==='filled','Оси 12 × 11 клеток');
  await take.mark('axes'); await take.frame(14);

  tool('X','select','Выделение'); await take.frame(19);
  const grip=[349,195];
  await take.tap(grip,32,6);
  check(app.selection.objects.length===2 && letter.every(o=>app.selection.objects.includes(o)),'Выбрана исходная P');
  await take.mark('pick-p'); await take.frame(10);
  const b=bounds(letter), cx=263, cy=212;
  const dx=cx-(b.left+b.right)/2, dy=cy-(b.top+b.bottom)/2;
  await take.gesture(grip,[grip[0]+dx,grip[1]+dy],0,43);
  check(letter.every(o=>Math.abs(app.doc.get(o.id).ox-o.ox-dx)<.1 &&
    Math.abs(app.doc.get(o.id).oy-o.oy-dy)<.1),'Сдвиг тех же штрихов P');
  const moved=bounds(app.selection.objects), ratio=.35;
  take.cue('Ctrl','Масштаб от центра');
  take.modifiers={ctrlKey:true}; take.keyEvent('keydown','ControlLeft');
  await take.gesture([moved.right,moved.bottom],[cx+(moved.right-cx)*ratio,cy+(moved.bottom-cy)*ratio],16,30,7);
  take.modifiers={}; take.keyEvent('keyup','ControlLeft');
  take.color('Q','Синий цвет','Escape'); await take.frame(18);
  const small=bounds(letter.map(o=>app.doc.get(o.id)));
  check(Math.abs((small.top+small.bottom)/2-cy)<3 && small.right-small.left<102 &&
    small.bottom-small.top>72 && small.bottom-small.top<84,'Размер и положение метки давления');
  await take.mark('p-on-axis');
  tool('D','pen','Ручка'); await take.frame(19);
  await write('volume',[27],24); await write('zero',[26],20);

  await take.travel(at(6*cell,8*cell),23);
  tool('H','hyperbola','Изотерма по осям'); await take.frame(18);
  take.color('W','Зелёный цвет'); await take.frame(17);
  take.cue('F2','Увеличить толщину');
  for(let i=0;i<5;i++){take.keyEvent('keydown','F2',{},i>0);await take.frame(i?3:7);}
  take.keyEvent('keyup','F2');
  const t2=await isotherm(green,72);
  await take.mark('green'); await take.frame(9);
  take.color('E','Красный цвет'); await take.frame(19);
  const t1=await isotherm(red,75);
  check(t1.shape.pv.diagonal<t2.shape.pv.diagonal,'Красная T₁ изначально ниже зелёной T₂');
  tool('D','pen','Ручка'); await take.frame(17);
  const rise=(finalDiagonal**2-t1.shape.pv.diagonal**2)/width;
  // Разводим индексы по высоте и до, и после исправления.
  const lift=rise+16;
  await write('redLabel',[16,17,21],25,0,rise+6);
  take.color('W','Зелёный цвет'); await take.frame(14);
  // Чуть правее конца ветви, чтобы жёлтая ручка и красная линия не закрывали T₂.
  await write('greenLabel',[16,17,24],13,64,20);
  await take.mark('labels'); await take.frame(11);
  take.color('E','Красный цвет'); await take.frame(14);
  await write('greaterLeft',[17,19,23],23);
  take.color('Q','Синий цвет'); await take.frame(12);
  await write('sign',[20],9);
  take.color('W','Зелёный цвет'); await take.frame(14);
  await write('greaterRight',[16,17,24],8);
  await take.travel([1080,422],18); take.hud.hidden=true;
  await take.mark('mistake'); await take.frame(60);

  // Сохраняем знак и обе части неравенства. Меняем только параметр красной
  // кривой стандартной ручкой X, затем переносим три штриха её подписи рамкой.
  tool('X','select','Выделение'); await take.frame(16);
  await take.tap(at(6*cell,2*cell),31,6);
  check(app.selection.selected===t1,'Выбрана нижняя красная изотерма');
  const handle=app.selection.handles().find(h=>h.name==='pvScale').point;
  await take.mark('pick-isotherm'); await take.frame(12);
  await take.travel([handle.x,handle.y],18);
  take.pointer('pointerdown',take.position); await take.frame(10);
  const fixed=[...app.doc.values()].filter(o=>o!==t1);
  const d0=t1.shape.pv.diagonal;
  for(let i=1;i<=78;i++) {
    const t=i/78, d=d0+(finalDiagonal-d0)*t*t*(3-2*t);
    take.pointer('pointermove',at(d,d));
    const current=app.doc.get(t1.id);
    checkLimits(current);
    check(Math.abs(current.shape.pv.diagonal-d)<.01,'Квадрат на биссектрисе следует за пером');
    if(i===45)await take.mark('raising');
    await take.frame();
  }
  await take.mark('raised'); await take.frame(10); take.pointer('pointerup',take.position);
  const corrected=app.doc.get(t1.id);
  check(corrected.shape.pv.diagonal>t2.shape.pv.diagonal && fixed.every(o=>app.doc.get(o.id)===o),
    'Выше зелёной стала та же T₁, остальные объекты не изменились');
  await take.frame(9); await clear();
  const label=movements.redLabel.map(id=>app.doc.get(id)), box=bounds(label);
  await take.travel([box.right+32,box.bottom+17],22);
  take.pointer('pointerdown',take.position); await take.frame(5);
  await take.travel([box.left-10,box.top-8],21,true); await take.mark('label-box'); await take.frame(8);
  take.pointer('pointerup',take.position);
  check(app.selection.objects.length===3 && label.every(o=>app.selection.objects.includes(o)),'Только подпись T₁');
  const penGrip=[label[0].ox,label[0].oy+7];
  await take.travel(penGrip,14); take.pointer('pointerdown',penGrip); await take.frame(7);
  // Обносим T₁ вокруг T₂ одним непрерывным движением.
  for(let i=1;i<=50;i++) {
    const t=i/50, angle=Math.PI*t*t*(3-2*t);
    take.pointer('pointermove',[penGrip[0]+90*Math.sin(angle),penGrip[1]-lift*(1-Math.cos(angle))/2]);
    if(i===25)await take.mark('label-passing');
    await take.frame();
  }
  take.pointer('pointerup',take.position); await take.frame(3);
  check(label.every(o=>{
    const after=app.doc.get(o.id);
    return after.ox===o.ox && after.pts===o.pts && Math.abs(after.oy-o.oy+lift)<.01;
  }) && fixed.every(o=>label.includes(o)||app.doc.get(o.id)===o),'Подпись перенесена к концу T₁, неравенство сохранено');
  await take.mark('label-moved'); await take.frame(9); await clear();
  await take.travel([1070,525],22); take.hud.hidden=true;
  const graph=await take.snapshot();
  await take.mark('drawing'); await take.frame(75);

  const before=[...app.doc.values()], guideY=140, endY=704, shiftY=endY-guideY;
  const units=before.filter(o=>graphIds.has(o.id));
  check(units.length===20 && units.every(o=>o.bbox.minY>=guideY) &&
    units.filter(o=>o.color===green).length===7 && units.filter(o=>o.color===red).length===7 &&
    units.filter(o=>o.color===blue).length===6,'Состав цветного графика из образца');
  const view=app.view.version;
  take.key('KeyV','⌘ ⇧ V','Вертикальное раздвижение',{metaKey:true,shiftKey:true});
  check(app.tool.id==='space' && !app.selection?.objects.length,'Раздвижение без выделения');
  await take.frame(25); await take.travel([1060,guideY],30);
  take.pointer('pointerdown',take.position);
  await take.mark('guide'); await take.frame(17);
  await take.travel([1060,445],34,true); await take.mark('moving');
  await take.travel([1060,endY],31,true); await take.frame(8);
  take.pointer('pointerup',take.position); await take.mark('space-release');
  for(const o of before) {
    const after=app.doc.get(o.id), expected=o.bbox.minY>=guideY?shiftY:0;
    check(after && after.ox===o.ox && after.oy===o.oy+expected && after.pts===o.pts && after.color===o.color &&
      (!graphIds.has(o.id)||after.bbox.minY>innerHeight),'Раздвигаются целые объекты ниже линии');
  }
  check(app.view.version===view && app.doc.size===before.length,'Холст неподвижен, все объекты доступны');
  await take.frame(28); take.hud.hidden=true; await take.frame(43); await take.mark('exit');
  return {graph,end:await take.snapshot(),graphObjects:units.length,guideY,shiftY,movements};
}
