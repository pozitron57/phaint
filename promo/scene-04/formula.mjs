// Строка пишется слева направо в экранных координатах на повёрнутом холсте.
// У a, i и n те же траектории, что и у букв логотипа.
import { strokes } from '../scene-01/lettering.mjs';
import { check } from '../input.mjs';

const original=(letter,left)=>strokes.filter(s=>s.letter===letter).map(s=>({
  d:s.d, left, baseline:138, scale:.385, dot:s.dot,
}));
const lines=(...paths)=>paths.map(d=>({d}));
const glyphs={
  a:original('a',266), i:original('i',343), n:original('n',386),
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
  ['s',207,0,1,[19]],['i',233,0,1,[15,7]],['n',233+43*.385,0,1,[22]],
  ['open',294,0,1,[12]],['omega',310,0,1,[21]],['zero',344,8,.68,[15]],
  ['t',364,0,1,[16,8]],['close',391,0,1,[12]],
];

export async function writeFormula(take) {
  const {app}=take, view=app.view;
  check(app.tool.id==='fountain' && view.rotSteps===4 && view.scale===2,'Перо на листе под углом 90°');
  const start=view.toScreen(234,607), ids=[], letters={};
  for(const [name,x,y,size,frames] of run) {
    const written=[];
    const bracket=name==='open'||name==='close';
    const weight=size<1 ? .65 : bracket ? .76 : 1;
    for(const [j,g] of glyphs[name].entries()) {
      const axis=document.createElementNS('http://www.w3.org/2000/svg','path');
      axis.setAttribute('d',g.d);
      const length=axis.getTotalLength(), duration=frames[j], samples=duration*5;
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
        const pressure=g.dot ? .64 : weight*(.21+edge*(.47+.22*down));
        const time=(began+u*duration)*1000/60;
        take.pointer(i?'pointermove':'pointerdown',p,pressure,time);
        if(i===samples)take.pointer('pointerup',p,0,time);
        if(i&&i%5===0)await take.frame();
      }
      const stroke=[...app.doc.values()].at(-1);
      check(app.doc.size===count+1 && stroke.nibAngle!==undefined && !stroke.shape,'Штрих пера '+name);
      written.push(stroke.id);ids.push(stroke.id);
    }
    if(name==='i'){letters[5]=written[0];letters[6]=written[1];}
    if(name==='n')letters[7]=written[0];
    if(name==='zero')await take.mark('omega-zero');
  }
  return {ids,letters};
}
