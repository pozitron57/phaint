// Сохранённая русская шпаргалка и первая сцена. Каждая клавиша — выбираемый SVG-объект.
import { makeSvg } from '../../src/core/types.ts';
import { check } from '../input.mjs';
import { strokes } from './lettering.mjs';

const sheet = { x: 191, y: 205, scale: .69 };
const origin = [328, 26], size = .99;
const point = (x,y) => [origin[0]+size*x,origin[1]+size*y];
const writingFrame = f => 210 + Math.round((f - 63) / .6);
const name = 'Клавиатура.svg';

export async function makeKeyboard(take, source) {
  const root = new DOMParser().parseFromString(source,'image/svg+xml').documentElement;
  const group = root.querySelector('g'), keys = [], furniture = [];
  let current;
  for (const e of group.children) {
    if (e.localName === 'rect') {
      const h=+e.getAttribute('height');
      if (h>1 && h<100) {
        current={ x:+e.getAttribute('x'), y:+e.getAttribute('y'), w:+e.getAttribute('width'), h, elements:[] };
        keys.push(current);
      } else current=null;
    }
    (current?.elements??furniture).push(e);
  }
  check(keys.length===78,'Неверное число клавиш');
  const fragment = (list,x,y,w,h) => {
    const svg=root.cloneNode(false), g=group.cloneNode(false);
    svg.removeAttribute('aria-labelledby'); svg.removeAttribute('role');
    svg.setAttribute('viewBox',[x,y,w,h].join(' ')); svg.setAttribute('width',w*sheet.scale); svg.setAttribute('height',h*sheet.scale);
    list.forEach(e=>g.append(e.cloneNode(true))); svg.append(g);
    return new XMLSerializer().serializeToString(svg);
  };
  const objects=[makeSvg(1,1,sheet.x,sheet.y,1302*sheet.scale,722*sheet.scale,fragment(furniture,0,0,1302,722))];
  for (const [i,k] of keys.entries()) {
    const x=k.x-1,y=k.y-1,w=k.w+2,h=k.h+2;
    objects.push(makeSvg(i+2,i+2,sheet.x+x*sheet.scale,sheet.y+y*sheet.scale,w*sheet.scale,h*sheet.scale,fragment(k.elements,x,y,w,h)));
    k.id=i+2; k.label=k.elements[1].textContent;
    k.center=[sheet.x+(k.x+k.w*.5)*sheet.scale,sheet.y+(k.y+k.h*.53)*sheet.scale];
  }
  const svg=await take.app.files.worker.run('svg',{objects,grid:{enabled:true,step:32,save:false},baseScale:1,view:{scale:1,rotSteps:0,x:640,y:360}});
  return {svg,keys};
}

export async function sceneOne(take, keyboard) {
  const app=take.app;
  await take.frame(12);
  await take.open(name,keyboard.svg,79);
  await take.frame(45); await take.mark('keyboard');
  const f=keyboard.keys.find(k=>k.label==='F');
  await take.travel(f.center,28); await take.frame(32);
  take.key('KeyF','F','Перо'); check(app.tool.id==='fountain','Инструмент F');
  await take.frame(24);
  take.cue('F2','Толще · удерживать');
  for(let i=0;i<11;i++){take.keyEvent('keydown','F2',{},i>0);await take.frame(i?2:8);}
  take.keyEvent('keyup','F2');
  const first=point(8,104);
  await take.travel(first,210-take.total);
  const letters = new Map();
  for (const s of strokes) {
    const path=take.axis(s.d), a=path.getPointAtLength(0);
    await take.travel(point(a.x,a.y),writingFrame(s.start)-take.total);
    if (s===strokes[0]) {take.gestureCue('Письмо пером'); await take.mark('writing-start');}
    const o=await take.write(s.d,origin,size,writingFrame(s.end)-writingFrame(s.start),(d,length,down,u)=>{
      if (s.dot) return .77;
      const edge=Math.min(1,d/9,(length-d)/15);
      const lift=s.letter==='t'&&!s.accent?Math.min(1,(1-u)*2.4):1;
      return .13+edge*lift*(s.accent??1)*(.44+.24*down+.045*Math.sin(u*10));
    });
    check(o.kind==='stroke' && o.nibAngle!==undefined,'Штрих пера '+s.letter);
    if (!letters.has(s.letter)) letters.set(s.letter,[]);
    letters.get(s.letter).push(o.id);
  }
  await take.mark('writing-end'); await take.frame(20);
  take.key('KeyX','X','Выбор'); await take.frame(19);
  // Отдельные касания для точки, перекладины и чаши P объединяем обычной командой редактора.
  for (const [letter,a,b] of [['P',[114,91],[193,55]],['i',[350,115],[371,58]],['t',[512,69],[551,72]]]) {
    take.gestureCue('Выбрать штрих '+letter); await take.tap(point(...a),11,3);
    take.cue('⌘ + касание','Добавить штрих'); await take.tap(point(...b),10,3,{metaKey:true});
    check(app.selection.objects.length===2 && app.selection.objects.every(o=>letters.get(letter).includes(o.id)),'Выбор двух штрихов '+letter);
    take.key('KeyG','⌘ G','Сгруппировать букву',{metaKey:true}); await take.frame(14);
    take.key('Escape','Esc','Снять выделение'); await take.frame(5);
  }
  const firstKeys=['space','P','esc'].map(label=>keyboard.keys.find(k=>k.label===label));
  const others=keyboard.keys.filter(k=>!firstKeys.includes(k)&&k!==f);
  // После первых раздельных касаний рука читает соседние ряды змейкой.
  others.sort((a,b)=>a.y-b.y || (Math.round(a.y/60)%2 ? b.x-a.x : a.x-b.x));
  const order=[...firstKeys,...others,f];
  const erase=async(p,id,gap,caption,count)=>{
    await take.tap(p,Math.max(1,gap-2),gap>9?4:1);
    check(app.selection.objects.length===1 && app.selection.selected.id===id,'Удаление '+caption+' ('+id+')');
    take.key('Backspace','⌫',caption,{},count);
    check(!app.doc.get(id),'Клавиша осталась в документе');
    await take.frame(gap>9?5:1);
  };
  take.gestureCue('Касание по клавише');
  for (const [i,k] of order.entries()) {
    const gap=Math.max(2,Math.round(3+17*Math.exp(-i/5)));
    if (i===3) await erase([sheet.x+100*sheet.scale,sheet.y+43*sheet.scale],1,13,'Удалить лист','');
    await erase(k.center,k.id,gap,'Удалить клавишу',(i+1)+' / 78');
    if (i===0) await take.mark('first-delete');
  }
  check(app.doc.size===9 && new Set([...app.doc.values()].map(o=>o.groups?.[0]??o.id)).size===6,'Должно остаться шесть букв');
  await take.travel([940,228],12);
  take.hud.hidden=true; await take.frame(20); await take.mark('title');
  return { h:letters.get('h')[0], title:await take.snapshot() };
}
