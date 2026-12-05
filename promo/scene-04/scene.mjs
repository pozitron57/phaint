// Синусоида и рукописная формула. Все жесты работают в обычном окне Phaint.
import { check } from '../input.mjs';

function box(objects) {
  const left=Math.min(...objects.map(o=>o.bbox.minX)), right=Math.max(...objects.map(o=>o.bbox.maxX));
  const top=Math.min(...objects.map(o=>o.bbox.minY)), bottom=Math.max(...objects.map(o=>o.bbox.maxY));
  return {left,right,top,bottom,x:(left+right)/2,y:(top+bottom)/2};
}

// Оси букв заданы от базовой линии. Реальные отсчёты и нажим рисуют отдельные штрихи.
const script={
  a:['M16 -16 C11 -22 3 -14 2 -7 C0 1 4 3 10 -3 Q14 -8 18 -17 Q13 -4 15 -1 Q17 1 20 -3'],
  t:['M10 -28 Q6 -13 4 -5 Q2 4 12 -2','M1 -17 Q7 -19 16 -18'],
  left:['M11 -30 C3 -23 -1 -7 4 4'], right:['M3 -29 C11 -22 10 -9 1 4'],
  equal:['M0 -13 Q9 -14 17 -13','M0 -6 Q8 -7 16 -6'],
  m:['M1 0 L4 -10 L3 -3 Q12 -17 10 -8 L8 0 Q20 -17 17 -7 L16 0'],
  omega:['M6 -17 C2 -12 -1 -2 4 0 Q10 3 13 -13 Q11 -1 16 0 C22 1 27 -12 23 -18'],
  s:['M22 -19 C16 -23 5 -19 6 -14 C7 -9 19 -8 17 -3 C15 2 3 4 1 -1 Q1 -5 5 -5'],
};

export async function sceneFour(take) {
  const {app}=take, previous=[...app.doc.values()];
  const read=id=>app.doc.get(id);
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
  async function moveLetters(ids,grip,cx,cy,ratio,name,marquee) {
    if(app.tool.id!=='select')tool('X','select','Выбрать '+name);
    else take.gestureCue('Выбрать '+name);
    await take.frame(12);
    if(marquee) await take.gesture([640,39],[852,198],17,27);
    else await take.tap(grip,17,5);
    check(app.selection.objects.length===ids.length && ids.every(id=>app.selection.objects.some(o=>o.id===id)),
      'Выбраны исходные штрихи '+name);
    const b=box(app.selection.objects), delta=[cx-b.x,cy-b.y];
    take.gestureCue('Перенести '+name);
    await take.gesture(grip,[grip[0]+delta[0],grip[1]+delta[1]],marquee?10:0,32);
    const m=box(app.selection.objects);
    take.cue('Ctrl + угол','Уменьшить '+name);
    take.modifiers={ctrlKey:true}; take.keyEvent('keydown','ControlLeft');
    await take.gesture([m.right,m.bottom],[m.x+(m.right-m.x)*ratio,m.y+(m.bottom-m.y)*ratio],12,22);
    take.modifiers={}; take.keyEvent('keyup','ControlLeft');
    const end=box(ids.map(read));
    check(Math.abs(end.x-cx)<3 && Math.abs(end.y-cy)<3 &&
      Math.abs((end.right-end.left)/(b.right-b.left)-ratio)<.035,'Размер и положение '+name+': '+JSON.stringify(end));
    await take.frame(11); await clear();
  }
  async function glyph(name,x,y,duration,fountain=false) {
    for(const d of script[name]) {
      const path=document.createElementNS('http://www.w3.org/2000/svg','path');
      path.setAttribute('d',d);
      const length=path.getTotalLength(), steps=Math.ceil(length*1.6), points=[];
      for(let i=0;i<=steps;i++) {
        const u=i/steps,p=path.getPointAtLength(u*length);
        const width=3.15*(.67+.40*Math.sin(Math.PI*u)+.10*Math.sin(2*Math.PI*u));
        points.push([p.x,p.y,width]);
      }
      await take.travel([x+points[0][0],y+points[0][1]],4);
      if(fountain) {
        const start=take.total, samples=duration*4;
        for(let i=0;i<=samples;i++) {
          const u=i/samples, p=path.getPointAtLength(u*length);
          take.pointer(i?'pointermove':'pointerdown',[x+p.x,y+p.y],.42+.32*Math.sin(Math.PI*u),(start+u*duration)*1000/60);
          if(i===samples)take.pointer('pointerup',[x+p.x,y+p.y],0,(start+duration)*1000/60);
          if(i&&i%4===0)await take.frame();
        }
      } else await take.writeStroke(points,[x,y],1,duration,1);
      check((last().nibAngle!==undefined)===fountain,'Штрих '+name);
    }
  }
  const screen=(x,y)=>{const p=app.view.toScreen(x,y);return [p.x,p.y];};
  async function turn(clockwise) {
    check(!app.selection?.objects.length,'Свободный поворот всего листа');
    for(let i=1;i<=4;i++) {
      take.key(clockwise?'ArrowRight':'ArrowLeft',clockwise?'⌘ →':'⌘ ←',
        clockwise?'Повернуть холст':'Вернуть холст',{metaKey:true},i+' / 4');
      check(app.view.rotSteps===(clockwise?i:4-i),'Угол листа');
      await take.frame(i===4?17:6);
    }
  }

  await take.mark('start'); await take.frame(12);
  tool('C','coordinates','Координатные оси'); await take.frame(17);
  color('Q','Синие оси'); await take.frame(12);
  await take.gesture([321,239],[1039,441],19,34);
  const axes=last();
  check(axes.shape.kind==='coordinates' && axes.ox===320 && axes.oy===440 && axes.shape.length===720 &&
    axes.shape.height===-200,'Наконечники осей на сетке');
  tool('L','line','Продолжить ось ускорения'); await take.frame(13);
  await take.gesture([320,440],[320,599],14,18);
  take.key('Digit2','2','Штриховые уровни амплитуды'); await take.frame(13);
  for(let i=0;i<6;i++) {
    take.key('F1','F1','Сделать направляющие тоньше',{},(i+1)+' / 6');
    await take.frame(3);
  }
  await take.gesture([320,360],[960,360],15,25);
  await take.gesture([320,520],[960,520],14,25);
  await moveLetters([4],[619,148],279,240,.37,'a');
  await moveLetters([8,9],[978,120],1092,440,.26,'t');
  await take.mark('axes');

  tool('S','sine','Синусоида'); await take.frame(14);
  take.key('Digit1','1','Сплошная линия'); await take.frame(10);
  color('E','Красная синусоида'); await take.frame(12);
  for(let i=0;i<5;i++){take.key('F2','F2','Толщина синусоиды',{},(i+1)+' / 5');await take.frame(3);}
  const period=app.settings.sine.period;
  await take.gesture([320,440],[320+2*period,440],21,41);
  const sineId=last().id, curve=()=>read(sineId).shape;
  check(curve().kind==='sine' && curve().cycles===2,'Два полных периода');
  tool('X','select','Параметры синусоиды'); await take.frame(12);
  const ampX=320+period/4;
  await take.tap([ampX,440-curve().amplitude],14,4);
  check(app.selection.objects[0]?.id===sineId,'Выбрана синусоида');
  take.gestureCue('Изменить амплитуду');
  await take.travel([ampX,440-curve().amplitude],4);
  take.pointer('pointerdown',take.position); await take.frame(5);
  await take.travel([ampX,400],14,true); await take.frame(10);
  await take.travel([ampX,360],20,true); take.pointer('pointerup',take.position);
  check(curve().amplitude===80,'Амплитуда равна двум клеткам'); await take.frame(15);
  await clear();
  await moveLetters([5,6,7],[673,149],686,206,.30,'in',true);
  tool('F','fountain','Перо · дописать s'); await take.frame(12);
  color('Q','Синяя подпись'); await take.frame(12);
  await glyph('s',636,221,22,true); await take.frame(12);
  await take.mark('sin');
  while(app.view.scale<1.999) {
    take.key('Equal','+','Приблизить график');
    await take.frame(7);
  }
  await turn(true); await take.mark('rotated');
  tool('X','select','Выбрать синусоиду'); await take.frame(12);
  const crest=screen(320+1.25*period,360);
  await take.tap(crest,16,5);
  check(app.selection.objects[0]?.id===sineId,'Синусоида на повёрнутом листе');
  const handle=screen(320+period,440), target=screen(640,440);
  check(Math.abs(target[0]-handle[0])<1 && target[1]>handle[1]+100,'Вертикальный ход ручки периода');
  take.gestureCue('Растянуть период');
  await take.gesture(handle,target,17,36,9);
  check(curve().period===320 && curve().cycles===2,'Период равен восьми клеткам');
  await take.mark('period'); await take.frame(18); await clear();
  await turn(false);
  take.key('Digit0','0','Масштаб 100 %'); await take.frame(18);
  check(app.view.scale===1 && app.view.angle===0,'Исходный вид');
  await take.mark('horizontal');

  tool('D','pen','Ручка · формула'); await take.frame(15);
  await glyph('a',470,218,14); await glyph('left',495,218,9);
  await glyph('t',506,218,9); await glyph('right',525,218,9);
  await glyph('equal',549,218,8);
  await glyph('a',583,218,13); await glyph('m',605,223,13);
  await glyph('left',719,218,9); await glyph('omega',732,218,16);
  await glyph('t',761,218,10); await glyph('right',780,218,9);
  await take.travel([1085,624],23);
  take.hud.hidden=true; take.tip.style.opacity='0';
  await take.mark('drawing'); await take.frame(91);
  const reused=[4,5,6,7,8,9];
  check(previous.every(o=>reused.includes(o.id)||read(o.id)===o),'Рисунки первых сцен сохранились');
  return {graph:await take.snapshot(),sineId,reused,graphObjects:app.doc.size-previous.length+reused.length};
}
