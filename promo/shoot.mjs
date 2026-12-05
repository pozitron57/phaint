// Сценарий выполняется внутри настоящего приложения, в отдельном проверочном профиле.
import { Take, check } from './input.mjs';
import { sceneTwo } from './scene-02/scene.mjs';
import { sceneThree } from './scene-03/scene.mjs';
import { sceneFour } from './scene-04/scene.mjs';

function brushes(settings) {
  const {version, sharedStyle, arrow, coordinates, pen, selection, line, parabola, hyperbola, ui} = settings;
  return {version, sharedStyle:{color:sharedStyle.color}, arrow:{width:arrow.width,headType:arrow.headType},
    coordinates:{headType:coordinates.headType}, pen:{width:pen.width,pressure:pen.pressure,smoothing:pen.smoothing},
    selection:{keepWidth:selection.keepWidth}, line:{width:line.width},
    parabola:{width:parabola.width}, hyperbola:{width:hyperbola.width}, ui:{toolbar:ui.toolbar}};
}

export async function record(options) {
  const take=new Take(options);
  check(innerWidth===1280 && innerHeight===720,'Окно должно быть 1280 × 720, получено '+innerWidth+' × '+innerHeight);
  const third=options.scene===3, fourth=options.scene===4;
  await take.open(options.scene===2?'Phaint.svg':'Финал.svg',options.title,fourth?38:third?20:9);
  if(!take.app.toolbar.el.hidden) {
    take.keyEvent('keydown','KeyN'); take.keyEvent('keyup','KeyN');
  }
  if(third) {
    take.keyEvent('keydown','KeyX'); take.keyEvent('keyup','KeyX');
  }
  if(fourth) {
    const mods={metaKey:true,shiftKey:true};
    take.keyEvent('keydown','KeyV',mods); take.keyEvent('keyup','KeyV',mods);
  }
  take.position=fourth?[1060,704]:third?[1112,684]:[1105,493]; take.hud.hidden=true; take.events=[]; take.lastKey=null;
  let graph;
  if(fourth) {
    graph=await sceneFour(take);
    check(take.sequence.every(f=>!f.menu),'Все меню четвёртой сцены скрыты');
  } else if(third) {
    graph=await sceneThree(take);
    check(take.sequence.every(f=>!f.menu),'Все меню третьей сцены скрыты');
  } else {
    const letters=[...take.app.doc.values()].sort((a,b)=>a.z-b.z);
    check(new Set(letters.map(o=>o.groups?.[0]??o.id)).size===6,'Отдельные буквы заставки');
    const result=await sceneTwo(take,{h:letters[2].id});
    graph={graph:result.graph,end:result.end,graphObjects:result.objects,repeats:result.repeats};
    const opened=take.marks['menu-open'], closed=take.marks['menu-closed'];
    check(closed-opened>=240 && take.sequence.every(f=>Boolean(f.menu)===(f.start>=opened && f.start<closed) &&
      (!f.menu||f.tool==='coordinates')), 'В кадре один показ настроек координат не короче четырёх секунд');
  }
  return {scene:options.scene,title:options.title,...graph,brushes:brushes(take.app.settings),
    frames:take.total,sequence:take.sequence,marks:take.marks,events:take.events,preview:options.preview};
}
