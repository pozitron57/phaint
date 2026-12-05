// Настоящие инструменты Phaint. Ластик укорачивает t, поворот даёт горизонтальную строку для пера.
import { check } from '../input.mjs';
import { writeFormula } from './formula.mjs';

function box(objects) {
  const left=Math.min(...objects.map(o=>o.bbox.minX)), right=Math.max(...objects.map(o=>o.bbox.maxX));
  const top=Math.min(...objects.map(o=>o.bbox.minY)), bottom=Math.max(...objects.map(o=>o.bbox.maxY));
  return {left,right,top,bottom,x:(left+right)/2,y:(top+bottom)/2};
}
function point(stroke,index) {
  return [stroke.ox+stroke.pts[3*index],stroke.oy+stroke.pts[3*index+1]];
}

export async function sceneFour(take) {
  const {app}=take, previous=[...app.doc.values()], read=id=>app.doc.get(id);
  const last=()=>[...app.doc.values()].at(-1);
  const tool=(letter,id,label)=>{
    take.key('Key'+letter,letter,label);
    check(app.tool.id===id,'Инструмент '+letter);
  };
  const color=(key,label)=>{
    take.key('Key'+key,key+' → N',label);
    take.keyEvent('keydown','KeyN'); take.keyEvent('keyup','KeyN');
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
  tool('C','coordinates','Координаты'); await take.frame(17);
  color('Q','Синий цвет'); await take.frame(12);
  await take.gesture([321,239],[1039,441],19,34);
  const axes=last();
  check(axes.shape.kind==='coordinates' && axes.ox===320 && axes.oy===440 && axes.shape.length===720 &&
    axes.shape.height===-200,'Наконечники осей на сетке');
  tool('L','line','Прямая'); await take.frame(13);
  await take.gesture([320,440],[320,599],14,18);
  take.key('Digit2','2','Штриховая линия'); await take.frame(13);
  for(let i=0;i<6;i++) {
    take.key('F1','F1','Уменьшить толщину',{},(i+1)+' / 6'); await take.frame(3);
  }
  await take.gesture([320,360],[960,360],15,25); await take.gesture([320,520],[960,520],14,25);
  await pick([619,148],[4]); await move([619,148],279,240); await resize(.37);
  await pick([978,120],[8,9]); await move([978,120],1111,457);
  take.key('KeyE','⌘ ⇧ E','Ластик',{metaKey:true,shiftKey:true});
  check(app.tool.id==='eraser','Ластик включён сочетанием'); await take.frame(18);
  const before=read(8), crossbar=read(9), count=before.pts.length/3, others=[...app.doc.values()].filter(o=>o.id!==8);
  const from=point(before,count-1);
  await take.travel(from,20); await take.mark('eraser-before'); await take.frame(12);
  take.pointer('pointerdown',from); await take.frame(5);
  // Идём от свободного кончика назад по петле до короткого выходного штриха у ножки t.
  const stops=72, keep=Math.round(count*.465);
  for(let i=1;i<=stops;i++) {
    const u=i/stops, progress=u*u*(3-2*u);
    const at=point(before,Math.round((count-1)*(1-progress)+keep*progress));
    take.pointer('pointermove',at,.58); await take.frame();
    if(i===41)await take.mark('eraser-contact');
  }
  take.pointer('pointerup',take.position);
  const pieces=[...app.doc.values()].filter(o=>o.groups?.includes('letter-t') && o.id!==9);
  check(!read(8)&&pieces.length===1&&crossbar===read(9)&&others.every(o=>read(o.id)===o),'Стёрта только петля t: '+pieces.map(o=>o.id));
  const stem=pieces[0];
  check(stem.nibAngle===before.nibAngle&&stem.pts.length>before.pts.length*.32&&stem.pts.length<before.pts.length*.50,
    'Ножка t и перекладина сохранились');
  await take.mark('trimmed'); await take.frame(21);
  const grip=point(stem,Math.floor(stem.pts.length/3*.66));
  await pick(grip,[stem.id,9]); await move(grip,1081,440); await resize(.30);
  await take.mark('axes');

  tool('S','sine','Синусоида'); await take.frame(14);
  take.key('Digit1','1','Сплошная линия'); await take.frame(10);
  color('E','Красный цвет'); await take.frame(12);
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
  await take.gesture([320+period,440],[640,440],18,40,9);
  check(curve().period===320 && curve().cycles===2,'Период в восемь клеток');
  await take.mark('period'); await take.frame(18); await clear();

  // Освобождаем верхний край. Буквы i и n будут написаны теми же движениями в строке формулы.
  await take.gesture([640,39],[852,198],17,27); selected([5,6,7]);
  take.key('Backspace','⌫','Удалить выделение'); await take.frame(18);
  check([5,6,7].every(id=>!read(id)),'Исходные i и n сняты со строки');
  await pan([670,430],296,-14);
  while(app.view.scale<2){take.key('Equal','+','Увеличить масштаб');await take.frame(8);}
  await turn(true); await take.mark('rotated');
  tool('F','fountain','Перо'); await take.frame(19);
  color('Q','Синий цвет'); await take.frame(16);
  for(let i=0;i<3;i++){take.key('F1','F1','Уменьшить толщину',{},(i+1)+' / 3');await take.frame(5);}
  const formula=await writeFormula(take);
  await take.travel([1025,227],17); await take.mark('ink-horizontal'); await take.frame(140);
  await turn(false); await take.frame(12);
  take.key('Digit0','0','Масштаб 100 %'); await take.frame(16);
  await pan([888,508],-296,14);
  const center=app.view.toWorld(640,360);
  check(app.view.scale===1&&app.view.angle===0&&center.x===640&&center.y===360,'Возврат к исходному виду');
  await take.travel([1085,624],22);
  take.hud.hidden=true; take.tip.style.opacity='0';
  await take.mark('drawing'); await take.frame(88);
  const changed=[4,5,6,7,8,9];
  check(previous.every(o=>changed.includes(o.id)||read(o.id)===o),'Предыдущие графики сохранились');
  const bounds=box(formula.ids.map(read));
  check(bounds.right<253&&bounds.left>155&&bounds.bottom-bounds.top>375&&bounds.top>165&&bounds.bottom<630,
    'Вертикальная формула слева от графика: '+JSON.stringify(bounds));
  const letterSources={1:1,2:2,3:3,4:4,...formula.letters,8:stem.id,9:9};
  return {graph:await take.snapshot(),sineId,formula:formula.ids,letterSources,graphObjects:app.doc.size-previous.length+changed.length};
}
