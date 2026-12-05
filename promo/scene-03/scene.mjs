import { check } from '../input.mjs';
import { handwriting } from './handwriting.mjs';

// Одна клетка исходного SVG занимает 30 единиц, одна клетка съёмочного холста — 40.
const scale = 40 / 30;
const origin = [400, 640];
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
  const color = (code, name, close = 'KeyN') => {
    take.key('Key'+code,code+(close==='KeyN'?' → N':' → Esc'),name);
    take.keyEvent('keydown',close); take.keyEvent('keyup',close);
  };
  const addFigure = () => {
    const o = [...app.doc.values()].at(-1);
    graphIds.add(o.id);
    return o;
  };
  async function write(name,durations,approach) {
    movements[name]=[];
    for(const [i,{at,points}] of handwriting[name].entries()) {
      // Метка V следует за правым наконечником: в образце горизонтальная ось длиннее на клетку.
      const offset=[origin[0]+(at[0]-240-(name==='volume'?30:0))*scale,origin[1]+(at[1]+240)*scale];
      await take.travel([offset[0]+points[0][0]*scale,offset[1]+points[0][1]*scale],i?6:approach);
      const o=await take.writeStroke(points,offset,scale,durations[i],scale);
      check(o.kind==='stroke' && !o.shape && o.nibAngle===undefined && o.color===app.currentColor,'Ручка для '+name);
      movements[name].push(o.id); graphIds.add(o.id);
    }
  }
  async function isotherm(near,expectedColor) {
    const far=8*40, gap=near*40;
    const start=[origin[0]+gap,origin[1]-far], end=[origin[0]+far,origin[1]-gap];
    await take.gesture(start,end,24,52,8);
    const o=addFigure();
    check(o.color===expectedColor && o.shape.kind==='hyperbola' && o.ox===start[0] && o.oy===start[1] &&
      o.shape.length===far-gap && o.shape.height===far-gap,'Изотерма по узлам образца');
    for(let i=0;i<o.pts.length;i+=3) {
      const reflected=o.pts.length-3-i;
      check(Math.abs(o.ox+o.pts[i]-origin[0]-(origin[1]-o.oy-o.pts[reflected+1]))<.001,
        'Зеркальные точки ветви относительно биссектрисы');
    }
    await take.frame(14);
    return o;
  }

  await take.mark('start'); await take.frame(12);
  tool('C','coordinates','Квадратные оси pV'); await take.frame(25);
  color('Q','Синие оси'); await take.frame(17);
  await take.gesture([403,283],[758,642],25,43,8);
  const axes=addFigure();
  check(axes.shape.kind==='coordinates' && axes.ox===origin[0] && axes.oy===origin[1] &&
    axes.shape.length===360 && axes.shape.height===-360 && axes.shape.headType==='filled','Оси по девять клеток');
  await take.mark('square'); await take.frame(18);

  tool('X','select','Выбрать P из надписи'); await take.frame(19);
  const grip=[349,195];
  await take.tap(grip,32,6);
  check(app.selection.objects.length===2 && letter.every(o=>app.selection.objects.includes(o)),'Выбрана исходная P');
  await take.mark('pick-p'); await take.frame(10);
  const b=bounds(letter), cx=375, cy=274;
  const dx=cx-(b.left+b.right)/2, dy=cy-(b.top+b.bottom)/2;
  take.gestureCue('Перетащить P к оси давления');
  await take.gesture(grip,[grip[0]+dx,grip[1]+dy],0,43);
  check(letter.every(o=>Math.abs(app.doc.get(o.id).ox-o.ox-dx)<.1 &&
    Math.abs(app.doc.get(o.id).oy-o.oy-dy)<.1),'Сдвиг тех же штрихов P');
  const moved=bounds(app.selection.objects), ratio=.35;
  take.cue('Ctrl + угол','Уменьшить P от центра');
  take.modifiers={ctrlKey:true}; take.keyEvent('keydown','ControlLeft');
  await take.gesture([moved.right,moved.bottom],[cx+(moved.right-cx)*ratio,cy+(moved.bottom-cy)*ratio],16,30,7);
  take.modifiers={}; take.keyEvent('keyup','ControlLeft');
  color('Q','Синий для P','Escape'); await take.frame(18);
  const small=bounds(letter.map(o=>app.doc.get(o.id)));
  check(Math.abs((small.top+small.bottom)/2-cy)<3 && small.right-small.left<102 &&
    small.bottom-small.top>72 && small.bottom-small.top<84,'Размер и положение метки давления');
  await take.mark('p-on-axis');
  tool('D','pen','Ручка · подписи осей'); await take.frame(19);
  await write('volume',[27],24); await write('zero',[26],20);

  tool('H','hyperbola','Первая изотерма'); await take.frame(18);
  color('W','Зелёный · T₁'); await take.frame(17);
  take.cue('F2','Толщина кривой');
  for(let i=0;i<5;i++){take.keyEvent('keydown','F2',{},i>0);await take.frame(i?3:7);}
  take.keyEvent('keyup','F2');
  const low=await isotherm(1,green);
  tool('D','pen','Ручка · T₁'); await take.frame(17);
  await write('greenLabel',[16,18,19],14);
  await take.mark('green-labeled'); await take.frame(27);

  tool('H','hyperbola','Вторая изотерма'); await take.frame(19);
  color('E','Красный · T₂'); await take.frame(19);
  const high=await isotherm(3,red);
  check(low.pts[2]===high.pts[2] && high.ox>low.ox && high.oy===low.oy,'Одинаковая толщина, красная ветвь выше зелёной');
  tool('D','pen','Ручка · T₂'); await take.frame(17);
  await write('redLabel',[16,17,25],14);
  await take.mark('red-labeled'); await take.frame(24);

  take.gestureCue('Сравнить температуры');
  await write('greaterLeft',[17,19,23],23);
  color('Q','Синий знак сравнения'); await take.frame(12);
  await write('sign',[20],9);
  color('W','Зелёный · T₁'); await take.frame(14);
  await write('greaterRight',[16,17,19],8);
  await take.travel([1070,525],20); take.hud.hidden=true;
  const graph=await take.snapshot();
  await take.mark('drawing'); await take.frame(167);

  const before=[...app.doc.values()], guideY=194, endY=704, shiftY=endY-guideY;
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
