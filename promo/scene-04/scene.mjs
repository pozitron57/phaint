// Настоящие инструменты Phaint. Ластик укорачивает t, поворот даёт горизонтальную строку для пера.
import { check } from '../input.mjs';
import { cutLetters, writeFormula } from './formula.mjs';

function box(objects) {
  const left=Math.min(...objects.map(o=>o.bbox.minX)), right=Math.max(...objects.map(o=>o.bbox.maxX));
  const top=Math.min(...objects.map(o=>o.bbox.minY)), bottom=Math.max(...objects.map(o=>o.bbox.maxY));
  return {left,right,top,bottom,x:(left+right)/2,y:(top+bottom)/2};
}
function point(stroke,index) {
  return [stroke.ox+stroke.pts[3*index],stroke.oy+stroke.pts[3*index+1]];
}

// Идём от конца петли по длине дуги, независимо от плотности отсчётов пера.
function rubbingPath(stroke,keep,frames) {
  const path=[point(stroke,stroke.pts.length/3-1)], lengths=[0];
  for(let j=stroke.pts.length/3-2;j>=keep;j--) {
    const p=point(stroke,j), last=path.at(-1);
    const step=Math.hypot(p[0]-last[0],p[1]-last[1]);
    if(!step)continue;
    lengths.push(lengths.at(-1)+step);
    path.push(p);
  }
  const result=[];
  let segment=1;
  for(let i=1;i<=frames;i++) {
    const t=i/frames, u=t-.019*Math.sin(2*Math.PI*t)+.005*Math.sin(6*Math.PI*t);
    const s=lengths.at(-1)*u;
    while(segment<path.length-1 && lengths[segment]<s) segment++;
    const a=path[segment-1], b=path[segment], k=(s-lengths[segment-1])/(lengths[segment]-lengths[segment-1]);
    // Девять взмахов с небольшим наклоном. У ножки буквы уменьшаем размах.
    const width=16+2.8*Math.cos(5*Math.PI*u);
    const reach=width*Math.min(1,(1-u)*10);
    const dy=reach*Math.sin(9*2*Math.PI*u);
    result.push([a[0]+k*(b[0]-a[0])-.30*dy,a[1]+k*(b[1]-a[1])+dy]);
  }
  return result;
}

export async function sceneFour(take) {
  const {app}=take, previous=[...app.doc.values()], read=id=>app.doc.get(id);
  const last=()=>[...app.doc.values()].at(-1);
  const tool=(letter,id,label)=>{
    take.key('Key'+letter,letter,label);
    check(app.tool.id===id,'Инструмент '+letter);
  };
  const clear=async()=>{
    take.key('Escape','Esc','Снять выделение');
    check(!app.selection?.objects.length,'Выделение снято');
    await take.frame(8);
  };
  function selected(ids) {
    check(app.selection.objects.length===ids.length && ids.every(id=>app.selection.objects.some(o=>o.id===id)),
      'Выбраны нужные штрихи '+ids);
  }
  async function pick(grip,ids) {
    if(app.tool.id!=='select')tool('X','select','Выделение');
    await take.frame(12); await take.tap(grip,17,5); selected(ids);
  }
  async function move(grip,x,y) {
    const b=box(app.selection.objects),dx=x-b.x,dy=y-b.y;
    if(Math.hypot(dx,dy)>5)await take.gesture(grip,[grip[0]+dx,grip[1]+dy],0,32);
  }
  async function resize(ratio) {
    const b=box(app.selection.objects);
    take.cue('Ctrl','Масштаб от центра');
    take.modifiers={ctrlKey:true}; take.keyEvent('keydown','ControlLeft');
    await take.gesture([b.right,b.bottom],[b.x+(b.right-b.x)*ratio,b.y+(b.bottom-b.y)*ratio],12,25);
    take.modifiers={}; take.keyEvent('keyup','ControlLeft');
    const end=box(app.selection.objects);
    check(Math.abs((end.right-end.left)/(b.right-b.left)-ratio)<.04,'Размер буквы');
    await take.frame(10); await clear();
  }
  async function turn(clockwise) {
    check(!app.selection?.objects.length,'Поворот всего листа');
    for(let i=1;i<=4;i++) {
      const step=clockwise?i:4-i;
      take.key(clockwise?'ArrowRight':'ArrowLeft',clockwise?'⌘ →':'⌘ ←',
        'Поворот холста',{metaKey:true},(22.5*step).toLocaleString('ru')+'°');
      check(app.view.rotSteps===step,'Угол листа');
      await take.frame(i===4?17:7);
    }
  }
  async function pan(from,dx,dy) {
    await take.travel(from,15);
    take.cue('Пробел','Сдвиг холста');
    take.keyEvent('keydown','Space');
    await take.travel([from[0]+dx,from[1]+dy],32);
    take.keyEvent('keyup','Space');
  }

  await take.mark('start'); await take.frame(12);
  // Одна непрерывная стрелка проходит через ноль. Обе оси рисуются одним пресетом.
  tool('A','arrow','Стрелочка'); await take.frame(17);
  take.color('Q','Синий цвет'); await take.frame(12);
  await take.gesture([321,599],[321,239],21,28);
  const vertical=last();
  await take.gesture([321,441],[1039,441],16,36);
  const horizontal=last();
  check(vertical.shape.kind==='arrow'&&vertical.ox===320&&vertical.oy===600&&vertical.shape.length===0&&
    vertical.shape.height===-360&&horizontal.shape.kind==='arrow'&&horizontal.ox===vertical.ox&&horizontal.oy===440&&
    horizontal.shape.length===720&&horizontal.shape.height===0&&horizontal.pts[2]===vertical.pts[2]&&
    horizontal.color===vertical.color,'Две оси одной толщины, вертикаль без стыка');
  await take.mark('continuous-axis');
  tool('L','line','Прямая'); await take.frame(12);
  take.key('Digit2','2','Штриховая линия'); await take.frame(13);
  for(let i=0;i<6;i++) {
    take.key('F1','F1','Уменьшить толщину',{},(i+1)+' / 6'); await take.frame(3);
  }
  await take.gesture([320,360],[960,360],15,25); await take.gesture([320,520],[960,520],14,25);
  await pick([619,148],[4]); await move([619,148],279,240); await resize(.37);
  await pick([978,120],[8,9]); await move([978,120],1111,457);
  take.key('KeyE','⌘ ⇧ E','Ластик',{metaKey:true,shiftKey:true});
  check(app.tool.id==='eraser','Ластик включён сочетанием'); await take.frame(12);
  const before=read(8), crossbar=read(9), count=before.pts.length/3, others=[...app.doc.values()].filter(o=>o.id!==8);
  const from=point(before,count-1);
  await take.travel(from,20); await take.mark('eraser-before'); await take.frame(5);
  take.pointer('pointerdown',from); await take.frame(2);
  const path=rubbingPath(before,Math.round(count*.465),96);
  for(const [i,at] of path.entries()) {
    take.pointer('pointermove',at,.58); await take.frame();
    if(i===47)await take.mark('eraser-contact');
  }
  take.pointer('pointerup',take.position);
  const pieces=[...app.doc.values()].filter(o=>o.groups?.includes('letter-t') && o.id!==9);
  check(!read(8)&&pieces.length===1&&crossbar===read(9)&&others.every(o=>read(o.id)===o),'Стёрта только петля t: '+pieces.map(o=>o.id));
  const stem=pieces[0];
  check(stem.nibAngle===before.nibAngle&&stem.pts.length>before.pts.length*.32&&stem.pts.length<before.pts.length*.50,
    'Ножка t и перекладина сохранились');
  await take.mark('trimmed'); await take.frame(13);
  const grip=point(stem,Math.floor(stem.pts.length/3*.66));
  await pick(grip,[stem.id,9]); await move(grip,1081,440); await resize(.30);
  await take.mark('axes');

  tool('S','sine','Синусоида'); await take.frame(14);
  take.key('Digit1','1','Сплошная линия'); await take.frame(10);
  take.color('E','Красный цвет'); await take.frame(12);
  for(let i=0;i<5;i++){take.key('F2','F2','Увеличить толщину',{},(i+1)+' / 5');await take.frame(3);}
  const period=app.settings.sine.period;
  await take.gesture([320,440],[320+2*period,440],21,41);
  const sineId=last().id, curve=()=>read(sineId).shape;
  check(curve().kind==='sine' && curve().cycles===2,'Два полных периода');
  const ampX=320+period/4;
  await pick([ampX,440-curve().amplitude],[sineId]);
  await take.travel([ampX,440-curve().amplitude],4);
  take.pointer('pointerdown',take.position); await take.frame(5);
  await take.travel([ampX,400],14,true); await take.frame(10);
  await take.travel([ampX,360],20,true); take.pointer('pointerup',take.position);
  check(curve().amplitude===80,'Амплитуда в две клетки'); await take.frame(15);
  // Четыре короткие волны помещаются точно между концами штриховых уровней.
  await take.gesture([320+period,440],[480,440],17,14,6);
  check(curve().period===160 && curve().cycles===2,'Период в четыре клетки'); await take.frame(10);
  const gripLength=app.selection.handles().find(h=>h.name==='length').point;
  const startLength=[gripLength.x,gripLength.y];
  await take.travel(startLength,18); await take.mark('length-handle'); await take.frame(9);
  take.pointer('pointerdown',startLength); await take.frame(7);
  await take.travel([960,gripLength.y],54,true);
  check(curve().cycles===4 && curve().period===160 && curve().amplitude===80,'Ручка длины добавила две волны');
  await take.mark('four-waves'); await take.frame(27);
  await take.travel(startLength,39,true); take.pointer('pointerup',startLength);
  check(curve().cycles===2 && curve().period===160,'Возврат к двум волнам');
  await take.mark('two-waves'); await take.frame(15);
  await take.gesture([320+curve().period,440],[640,440],18,40,9);
  check(curve().period===320 && curve().cycles===2 && curve().amplitude===80,'Два периода по восемь клеток');
  await take.mark('period'); await take.frame(18); await clear();

  await take.gesture([640,39],[852,198],17,27); selected([5,6,7]);
  const letters=await cutLetters(take);
  await pan([670,430],346,22);
  while(app.view.scale<2){take.key('Equal','+','Увеличить масштаб');await take.frame(8);}
  await turn(true); await take.mark('rotated');
  tool('F','fountain','Перо'); await take.frame(19);
  take.color('Q','Синий цвет'); await take.frame(16);
  for(let i=0;i<4;i++){take.key('F1','F1','Уменьшить толщину',{},(i+1)+' / 4');await take.frame(5);}
  const formula=await writeFormula(take,letters);
  const bounds=box(formula.ids.map(read));
  await take.travel([937,60],17); await take.mark('ink-horizontal');
  await highlightFormula(take,bounds);
  check(take.total-take.marks['ink-horizontal']===140,'Маркер уложился в паузу перед поворотом');
  await turn(false); await take.frame(12);
  take.key('Digit0','0','Масштаб 100 %'); await take.frame(16);
  await pan([888,508],-346,-22);
  const center=app.view.toWorld(640,360);
  check(app.view.scale===1&&app.view.angle===0&&center.x===640&&center.y===360,'Возврат к исходному виду');
  await take.travel([1085,624],22);
  take.hud.hidden=true; take.tip.style.opacity='0';
  await take.mark('drawing'); await take.frame(88);
  const changed=[4,5,6,7,8,9];
  check(previous.every(o=>changed.includes(o.id)||read(o.id)===o),'Предыдущие графики сохранились');
  check(read(4).bbox.minX-bounds.right>40&&bounds.left>150&&bounds.bottom-bounds.top>375&&bounds.top>165&&bounds.bottom<630,
    'Вертикальная формула слева от графика: '+JSON.stringify(bounds));
  const letterSources={1:1,2:2,3:3,4:4,...formula.letters,8:stem.id,9:9};
  return {graph:await take.snapshot(),sineId,formula:formula.ids,letterSources,graphObjects:app.doc.size-previous.length+changed.length};
}

// При повороте на 90° нижняя граница надписи становится её левым краем на экране.
async function highlightFormula(take,bounds) {
  const {app}=take;
  const left=app.view.toScreen(bounds.x,bounds.bottom+1);
  const right=app.view.toScreen(bounds.x,bounds.top-1);
  await take.travel([left.x,60],22);
  take.key('Digit4','4','Маркер'); await take.frame(19);
  take.key('F2','F2','Увеличить толщину'); await take.frame(13);
  take.color('W','Зелёный цвет'); await take.travel([left.x,left.y],11);
  check(app.tool.id==='marker'&&app.ink.color==='#79ad65','Зелёный маркер');
  take.pointer('pointerdown',take.position); await take.frame(3);
  for(let i=1;i<=48;i++) {
    const t=i/48, u=t-.8*Math.sin(2*Math.PI*t)/(2*Math.PI);
    take.pointer('pointermove',[left.x+(right.x-left.x)*u,left.y+1.4*Math.sin(2*Math.PI*u)]);
    await take.frame();
    if(i===24)await take.mark('marker-half');
  }
  take.pointer('pointerup',take.position);
  const marker=[...app.doc.values()].at(-1);
  check(marker.marker&&marker.color==='#79ad65'&&marker.opacity===.5&&marker.bbox.minY<bounds.top&&
    marker.bbox.maxY>bounds.bottom,'Один полупрозрачный проход вдоль всей формулы');
  await take.travel([1048,230],10); await take.mark('highlighted'); await take.frame(14);
}
