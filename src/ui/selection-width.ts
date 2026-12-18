// Панель B в X. Общая шкала толщины и исходные штрихи текущего выделения.
import type { App } from '../app.ts';
import { rebuildShape, scaleDash, withShapeBounds } from '../core/shapes.ts';
import { makeStroke, type Obj, type StrokeObj } from '../core/types.ts';

function scaled(o:StrokeObj,factor:number):StrokeObj {
  if(factor===1)return o;
  const pts=o.pts.slice();
  // 2⁻¹⁴⁹ — минимальная положительная Float32. Нулевая ширина в файле недопустима.
  for(let i=2;i<pts.length;i+=3)pts[i]=Math.max(2**-149,Math.min(1e6,pts[i]*factor));
  const next={...o,...makeStroke(o.id,o.z,o.ox,o.oy,pts,o.color)};
  if(o.dash)next.dash=scaleDash(o.dash,factor);
  return o.shape?rebuildShape(next):withShapeBounds(next);
}

/** У рукописи первая точка может быть тоньше всей шкалы. Включаем проценты для
 * всего выделения с письмом, даже если первой выбрана фигура или картинка. */
export function selectionWidth(app:App) {
  let objects:readonly Obj[]|undefined,source:StrokeObj[]|undefined;
  let relative=false,percent=100,applying=false;
  const isRelative=()=>{
    const next=app.selection?.objects;
    if(objects!==next){
      objects=next;
      // editShapes синхронно обновляет и выделение, и панель. Остальные замены
      // объектов (F1/F2, Undo, новое выделение) задают новую исходную толщину.
      if(!applying){
        relative=!!objects?.some(o=>o.kind==='stroke'&&!o.shape&&!o.marker);
        source=undefined;percent=100;
      }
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
    const strokes=source??=selection.objects.filter(o=>o.kind==='stroke');
    if(!strokes.length)return;
    const factor=asPercent?v/100:Math.fround(v)===strokes[0].pts[2]?1:v/strokes[0].pts[2];
    if(asPercent)percent=v;
    let i=0;
    applying=true;
    try {selection.editShapes(()=>scaled(strokes[i++],factor),app.editGroup);}
    finally {applying=false;}
  };
  return {isRelative,percent:()=>percent,set};
}
