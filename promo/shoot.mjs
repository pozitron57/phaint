// Сценарий выполняется внутри настоящего приложения, в отдельном проверочном профиле.
import { Take, check } from './input.mjs';
import { makeKeyboard, sceneOne } from './scene-01/scene.mjs';
import { sceneTwo } from './scene-02/scene.mjs';

export async function record(options) {
  const take=new Take(options);
  check(innerWidth===1280 && innerHeight===720,'Окно должно быть 1280 × 720, получено '+innerWidth+' × '+innerHeight);
  const keyboard=await makeKeyboard(take,options.sheet);
  let title;
  if (options.scene===2) {
    await take.open('Phaint.svg',options.title,9);
    take.key('KeyX','X','Выбор'); take.position=[940,228]; take.hud.hidden=true; take.events=[];
    title={h:[...take.app.doc.values()].sort((a,b)=>a.z-b.z)[2].id,title:options.title};
  } else title=await sceneOne(take,keyboard);
  const cut=take.total;
  const graph=options.scene===1?null:await sceneTwo(take,title);
  return {keyboard:keyboard.svg,title:title.title,graph:graph?.graph,end:graph?.end,
    graphObjects:graph?.objects,repeats:graph?.repeats,frames:take.total,cut,
    sequence:take.sequence,marks:take.marks,events:take.events,scene:options.scene,preview:options.preview};
}
