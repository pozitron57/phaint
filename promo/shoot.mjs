// Сценарий выполняется внутри настоящего приложения, в отдельном проверочном профиле.
import { Take, check } from './input.mjs';
import { sceneTwo } from './scene-02/scene.mjs';

export async function record(options) {
  const take=new Take(options);
  check(innerWidth===1280 && innerHeight===720,'Окно должно быть 1280 × 720, получено '+innerWidth+' × '+innerHeight);
  await take.open('Phaint.svg',options.title,9);
  const letters=[...take.app.doc.values()].sort((a,b)=>a.z-b.z);
  check(new Set(letters.map(o=>o.groups?.[0]??o.id)).size===6,'Отдельные буквы заставки');
  take.position=[1105,493]; take.hud.hidden=true; take.events=[]; take.lastKey=null;
  const graph=await sceneTwo(take,{h:letters[2].id});
  return {title:options.title,graph:graph.graph,end:graph.end,graphObjects:graph.objects,repeats:graph.repeats,
    frames:take.total,sequence:take.sequence,marks:take.marks,events:take.events,preview:options.preview};
}
