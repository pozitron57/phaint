// Панель B в X. Общая шкала толщины и исходные штрихи текущего выделения.
import type { App } from '../app.ts';
import { rebuildShape, scaleDash, withShapeBounds } from '../core/shapes.ts';
import { makeStroke, type Obj, type StrokeObj } from '../core/types.ts';

type Source = {pts:Float32Array;dash?:StrokeObj['dash'];original?:StrokeObj};

function scaled(o:StrokeObj,source:Source,factor:number):StrokeObj {
  if(factor===1&&source.original)return source.original;
  const pts=source.pts.slice();
  // 2⁻¹⁴⁹ — минимальная положительная Float32. Нулевая ширина в файле недопустима.
  for(let i=2;i<pts.length;i+=3)pts[i]=Math.max(2**-149,Math.min(1e6,pts[i]*factor));
  const next={...o,...makeStroke(o.id,o.z,o.ox,o.oy,pts,o.color)};
  if(source.dash)next.dash=scaleDash(source.dash,factor);
  return o.shape?rebuildShape(next):withShapeBounds(next);
}

/** У рукописи первая точка может быть тоньше всей шкалы. Включаем проценты для
 * всего выделения с письмом, даже если первой выбрана фигура или картинка. */
export function selectionWidth(app:App) {
  let objects:readonly Obj[]|undefined,source:Source[]|undefined;
  let relative=false,percent=100,applying=false,state=-1;
  // Цвет, пунктир, прозрачность маркера и перенос не меняют исходную толщину.
  // При возврате к 100 % сохраняем эти правки, включая новую длину пунктира.
  const keepScale=(next:readonly Obj[]|undefined)=>{
    if(!relative||percent===100||!source||!objects||!next||objects.length!==next.length||app.history.state<=state)return false;
    let i=0;
    for(const [index,o] of next.entries()){
      const prev=objects[index];
      if(o.id!==prev.id)return false;
      if(o.kind!=='stroke')continue;
      if(prev.kind!=='stroke'||prev.pts!==o.pts)return false;
      if(o!==prev){
        source[i].original=undefined;
        if(o.dash!==prev.dash)source[i].dash=o.dash&&scaleDash(o.dash,100/percent);
      }
      i++;
    }
    return true;
  };
  const isRelative=()=>{
    const next=app.selection?.objects;
    if(objects!==next){
      // editShapes синхронно обновляет и выделение, и панель. F1/F2, Undo,
      // Redo после сброса и новое выделение задают новую исходную толщину.
      if(!applying&&!keepScale(next)){
        relative=!!next?.some(o=>o.kind==='stroke'&&!o.shape&&!o.marker);
        source=undefined;percent=100;
      }
      objects=next;state=app.history.state;
    }
    return relative;
  };
  const set=(v:number,asPercent:boolean)=>{
    const selection=app.selection;
    if(!selection?.objects.length)return;
    selection.finishNudge();
    if(isRelative()!==asPercent)return;
    if(asPercent?percent===v:app.selectedStroke?.pts[2]===Math.fround(v))return;
    // Каждый отсчёт ползунка берёт исходные Float32, без округления на каждом шаге.
    const strokes=source??=selection.objects.filter(o=>o.kind==='stroke').map(o=>({original:o,pts:o.pts,dash:o.dash}));
    if(!strokes.length)return;
    const factor=asPercent?v/100:Math.fround(v)===strokes[0].pts[2]?1:v/strokes[0].pts[2];
    if(asPercent)percent=v;
    let i=0;
    applying=true;
    try {selection.editShapes(o=>scaled(o,strokes[i++],factor),app.editGroup);}
    finally {applying=false;}
  };
  return {isRelative,percent:()=>percent,set};
}
