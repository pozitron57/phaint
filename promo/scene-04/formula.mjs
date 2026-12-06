// Строка пишется слева направо в экранных координатах на повёрнутом холсте.
// Буква a повторяет движение из заставки. Оба штриха i и буква n проходят через буфер Phaint.
import { strokes } from '../scene-01/lettering.mjs';
import { check, sleep } from '../input.mjs';

const letteringScale=.385;
const lines=(...paths)=>paths.map(d=>({d}));
const glyphs={
  a:[{d:strokes.find(s=>s.letter==='a').d,left:266,baseline:138,scale:letteringScale}],
  t:lines('M0 -10 C6 -17 13 -30 17 -37 C13 -26 6 -12 4 -5 C1 4 6 4 17 -4',
    'M0 -18 C7 -17 14 -22 21 -21'),
  s:lines('M22 -19 C17 -25 6 -23 4 -16 C2 -10 17 -9 16 -4 C15 2 5 5 1 1 C-1 -1 0 -4 3 -5'),
  open:lines('M11 -34 C3 -27 -2 -7 4 5'),close:lines('M4 -34 C13 -25 10 -7 1 5'),
  equal:lines('M0 -16 Q11 -17 22 -16','M0 -7 Q11 -8 22 -7'),
  m:lines('M0 -7 Q4 -10 7 -15 L2 0 C7 -9 14 -17 18 -15 C21 -13 15 -5 14 0 C21 -9 27 -17 31 -15 C34 -12 28 -5 28 -1 Q29 2 34 -3'),
  omega:lines('M7 -24 C3 -19 -2 -5 4 -1 C9 3 15 -4 16 -14 C13 -4 15 1 19 1 C27 2 34 -15 29 -23'),
  zero:lines('M12 -18 C5 -21 -2 -7 1 -2 C4 4 13 -2 15 -10 Q17 -16 12 -18'),
};
// Положение по строке, смещение от базовой линии, размер, время на каждый штрих.
const run=[
  ['a',0,0,1,[22]],['open',37,0,1,[12]],['t',53,0,1,[16,8]],['close',79,0,1,[12]],
  ['equal',103,0,1,[10,10]],['a',143,0,1,[21]],['m',174,8,.80,[17]],
  ['s',207,0,1,[19]],['in',233],
  ['open',294,0,1,[12]],['omega',310,0,1,[21]],['zero',344,8,.68,[15]],
  ['t',364,0,1,[16,8]],['close',391,0,1,[12]],
];

async function clipboardKey(take,code,keys,label) {
  take.key(code,keys,label,{metaKey:true});
  for(let i=0;take.app.clipboard.busy&&i<600;i++)await sleep(10);
  check(!take.app.clipboard.busy,'Операция с буфером завершилась');
}

export async function cutLetters(take) {
  const originals=take.app.selection.objects.slice().sort((a,b)=>a.z-b.z);
  await take.mark('in-selected'); await take.frame(12);
  await clipboardKey(take,'KeyX','⌘ X','Вырезать');
  check(originals.every(o=>!take.app.doc.get(o.id)),'Буквы вырезаны из названия');
  await take.mark('in-cut'); await take.frame(24);
  return originals;
}

async function insertLetters(take,originals,x,y) {
  const {app}=take, view=app.view, penColor=app.currentColor;
  const [body,dot,n]=originals;
  const left=body.bbox.minX, top=dot.bbox.minY;
  const width=n.bbox.maxX-left, height=body.bbox.maxY-top;
  // В исходной каллиграфии i начинается в (343,108), n в (386,108), строка проходит по y=138.
  const scale=letteringScale*(386-343)/(n.ox-body.ox);
  const targetX=x-(body.ox-left)*scale*view.scale;
  const targetY=y-((138-108)*letteringScale+(body.oy-top)*scale)*view.scale;
  // Вставка привязывает левый верхний угол к курсору, а [ поворачивает вокруг центра рамки.
  const shift=(width-height)*view.scale/2, stageX=innerWidth-24-width*view.scale;
  await take.frame(12); await take.travel([stageX+shift,targetY-shift],19);
  await clipboardKey(take,'KeyV','⌘ V','Вставить');
  const copies=app.selection.objects.slice().sort((a,b)=>a.z-b.z);
  check(copies.length===3&&copies.every((o,i)=>o.pts.length===originals[i].pts.length &&
    o.pts.every((v,j)=>v===originals[i].pts[j])),'Буфер сохранил каждый отсчёт i, точки и n');
  const ids=copies.map(o=>o.id), selected=()=>ids.map(id=>app.doc.get(id));
  await take.mark('in-pasted'); await take.frame(28);
  take.key('BracketLeft','[','Поворот выделения',{},'−90°');
  check(view.rotSteps===4&&selected().every((o,i)=>Math.abs(o.nibAngle-originals[i].nibAngle+Math.PI/2)<.0001),
    'Повернулись только буквы');
  await take.mark('in-turned'); await take.frame(24);
  const [i,,last]=selected();
  const corner=view.toScreen(i.bbox.maxX,last.bbox.minY);
  const w=width*view.scale*scale,h=height*view.scale*scale;
  await take.gesture([corner.x,corner.y],[stageX+w,targetY+h],19,36,6);
  await take.mark('in-small'); await take.frame(9);
  // При одинаковой высоте заголовок шире в нажимной части штрихов. Подгоняем её под перо формулы.
  for(let step=1;step<=5;step++) {
    take.key('F1','F1','Уменьшить толщину',{},step+' / 5'); await take.frame(4);
  }
  const grip=[stageX+.75*w,targetY+.7*h];
  await take.gesture(grip,[targetX+.75*w,grip[1]],10,32,5);
  take.key('KeyQ','Q → Esc','Синий цвет');
  take.keyEvent('keydown','Escape'); take.keyEvent('keyup','Escape'); await take.frame(16);
  take.key('KeyF','F','Перо'); await take.frame(14);
  check(app.tool.id==='fountain'&&selected().every(o=>o.color===penColor),'Цвет пера и вставки');
  const anchor=view.toScreen(selected()[0].ox,selected()[0].oy);
  check(Math.abs(anchor.x-x)<1&&Math.abs(anchor.y-y+30*letteringScale*view.scale)<1,
    'Положение i после сжатия '+JSON.stringify(anchor));
  await take.mark('sin'); await take.frame(15);
  return ids;
}

export async function writeFormula(take,originals) {
  const {app}=take, view=app.view;
  check(app.tool.id==='fountain' && view.rotSteps===4 && view.scale===2,'Перо на листе под углом 90°');
  const start=view.toScreen(234,607), ids=[], letters={};
  for(const [name,x,y,size,frames] of run) {
    if(name==='in') {
      const pasted=await insertLetters(take,originals,start.x+view.scale*x,start.y);
      ids.push(...pasted);
      originals.forEach((o,i)=>{letters[o.id]=pasted[i];});
      continue;
    }
    const bracket=name==='open'||name==='close';
    const weight=size<1 ? .65 : bracket ? .76 : name==='s' ? 1.12 : 1;
    for(const [j,g] of glyphs[name].entries()) {
      const axis=document.createElementNS('http://www.w3.org/2000/svg','path');
      axis.setAttribute('d',g.d);
      const length=axis.getTotalLength(), duration=frames[j], samples=duration*5;
      const bar=name==='equal'||(name==='t'&&j===1);
      const position=p=>[start.x+2*(x+(p.x-(g.left??0))*(g.scale??1)*size),
        start.y+2*(y+(p.y-(g.baseline??0))*(g.scale??1)*size)];
      const first=position(axis.getPointAtLength(0));
      await take.travel(first,j?4:6);
      const began=take.total, count=app.doc.size;
      for(let i=0;i<=samples;i++) {
        const u=i/samples,d=length*(u-.42*Math.sin(2*Math.PI*u)/(2*Math.PI));
        const p=position(axis.getPointAtLength(d)), a=axis.getPointAtLength(Math.max(0,d-.5));
        const b=axis.getPointAtLength(Math.min(length,d+.5)), down=(b.y-a.y)/(Math.hypot(b.x-a.x,b.y-a.y)||1);
        const edge=Math.min(1,d/3,(length-d)/4);
        const pressure=bar ? .61+.33*edge : weight*(.13+edge*(.44+.24*down+.045*Math.sin(10*u)));
        const time=(began+u*duration)*1000/60;
        take.pointer(i?'pointermove':'pointerdown',p,pressure,time);
        if(i===samples)take.pointer('pointerup',p,0,time);
        if(i&&i%5===0)await take.frame();
      }
      const stroke=[...app.doc.values()].at(-1);
      check(app.doc.size===count+1 && stroke.nibAngle!==undefined && !stroke.shape,'Штрих пера '+name);
      ids.push(stroke.id);
    }
    if(name==='zero')await take.mark('omega-zero');
  }
  return {ids,letters};
}
