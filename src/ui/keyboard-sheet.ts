// Карта черновика сочетаний. Обычные клавиши и комбинации разделены по модификаторам,
// жесты выбираются по контекстам из того же реестра, что и при проверке конфликтов.
import type { App } from '../app.ts';
import { registerActions } from '../actions-list.ts';
import { Actions, comboLabel, MODIFIERS, normalizeCombo, type ActionDef } from '../core/actions.ts';
import { translator, type Language } from '../core/language.ts';
import { h } from './dom.ts';
import { groups, keycaps } from './keyboard-layout.ts';

type Bindings=Record<string,string[]>;

/** Несколько жестов на одном модификаторе могут относиться к разным частям выделения. */
export function toolGestures(id:string,actions:ActionDef[]):ActionDef[] {
  const name=id.slice('tool.'.length);
  const local=name==='select'?['select.begin','select.move','resize','endpoint','rotate','pivot','selection.keys']
    :name==='selectBox'?['selection.keys']:[name==='arrowBoth'?'arrow':name];
  const gestures=actions.filter(d=>d.contexts);
  const context=(names:string[])=>gestures.filter(d=>d.contexts!.some(c=>names.includes(c)));
  const selected=context(local);
  if(name==='selectBox')selected.push(...gestures.filter(d=>d.id==='gesture.selectionBox'||d.id==='gesture.addSelection'));
  return [...selected,...context(['*','wheel'])];
}

/** В одной строке раскладки для каждой комбинации есть только одна команда.
 * Удерживаемые модификаторы зависят от инструмента и показываются в списке жестов. */
export function keyboardLayers(defs:ActionDef[],draft:Bindings):Map<string,Map<string,string>> {
  const layers=new Map<string,Map<string,string>>([['',new Map()]]);
  for(const def of defs){
    if(def.kind==='modifier')continue;
    for(const key of draft[def.id]??def.keys){
      const parts=normalizeCombo(key).split('+'),code=parts.pop()!;
      if(MODIFIERS.includes(code))continue;
      const mods=parts.join('+');
      if(!layers.has(mods))layers.set(mods,new Map());
      layers.get(mods)!.set(code,def.id);
    }
  }
  return layers;
}

export function keyboardSheet(app:App) {
  const keyboard=h('section',{class:'keyboard-sheet'});
  const layer=h('select',{class:'keyboard-layer'});
  const tool=h('select',{class:'keyboard-tool'});
  const toggle=h('button',{class:'btn keyboard-gestures',type:'button'});
  const heading=h('span');
  const controls=h('div',{class:'keyboard-controls'},heading,layer,toggle,tool);
  const image=h('img');
  image.draggable=false;
  const zoom=h('button',{class:'keyboard-zoom',type:'button','aria-pressed':'false'},image);
  const legend=h('div',{class:'keyboard-legend'});
  const map=h('div',{class:'keyboard-map'},zoom,legend);
  const gestures=h('div',{class:'keyboard-details'});
  keyboard.append(controls,map,gestures);
  let selected='tool.'+(app.tool.id==='arrow'&&app.settings.arrow.both?'arrowBoth':
    app.selection?.dragMode==='box'?'selectBox':app.tool.id);
  let details=false;
  function refresh(language:Language,draft:Bindings):void{
    // Полный перевод карты и её легенды доступен до сохранения языка в настройках.
    const t=translator(language),actions=new Actions();
    registerActions(app,actions,t);
    actions.setOverrides(draft);
    const defs=actions.list(),titles=new Map(defs.map(d=>[d.id,d.title]));
    const layers=keyboardLayers(defs,draft);
    const label=(key:string)=>comboLabel(key,t);
    const join=(keys:string[])=>keys.length?keys.map(label).join(' / '):t('settings.unassigned');
    const keys=(id:string)=>join(actions.keysOf(id));
    const previous=layer.value;
    const updated=defs.filter(d=>actions.keysOf(d.id).map(normalizeCombo).join()!==d.keys.map(normalizeCombo).join());
    const pending=defs.some(d=>actions.keysOf(d.id).join()!==app.actions.keysOf(d.id).join());
    keyboard.lang=language;
    legend.replaceChildren();
    gestures.replaceChildren();
    keyboard.setAttribute('aria-label',t('settings.keyboardMap'));
    layer.setAttribute('aria-label',t('keyboard.modifiers'));
    tool.setAttribute('aria-label',t('help.tools'));
    layer.replaceChildren(...[...layers.keys()].sort((a,b)=>a.length-b.length).map(value=>
      h('option',{value},value?comboLabel(value):t('keyboard.plain'))));
    layer.value=layers.has(previous)?previous:'';
    tool.replaceChildren(...defs.filter(d=>d.group==='tools').map(d=>h('option',{value:d.id},d.title)));
    tool.value=selected;
    const setZoom=(expand:boolean)=>{
      zoom.setAttribute('aria-pressed',String(expand));
      zoom.title=t(expand?'settings.fitKeyboard':'settings.enlargeKeyboard');
      if(!expand)map.scrollTop=map.scrollLeft=0;
    };
    zoom.onclick=()=>setZoom(zoom.getAttribute('aria-pressed')!=='true');
    setZoom(zoom.getAttribute('aria-pressed')==='true');
    const row=(id:string,binding:string,text:string)=>h('div',{'data-binding':id},h('strong',{},binding),h('span',{},text));
    function showMap(){
      const mods=layer.value,bindings=layers.get(mods)!;
      const caps=keycaps(bindings,t,16,titles,mods.split('+'));
      const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1302" height="376" viewBox="0 0 1302 376" font-family="Helvetica Neue, Helvetica, Arial, sans-serif">'+caps.join('')+'</svg>';
      image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
      image.alt=t('keyboard.description');
      legend.replaceChildren();
      if(mods){
        const list=h('div',{class:'keyboard-combos'});
        for(const [code,id] of bindings)list.append(row(id,label(mods+'+'+code),titles.get(id)!));
        legend.append(list);
      }else{
        // Здесь также видны снятые клавиши и назначения вне клавиатуры MacBook.
        if(updated.length){
          const list=h('div',{class:'keyboard-combos'});
          for(const d of updated)list.append(row(d.id,keys(d.id),d.title));
          legend.append(h('h3',{},t('settings.modified')),list);
        }
        const columns=h('div',{class:'keyboard-columns'});
        for(const [title,entries] of groups){
          const column=h('div',{},h('h3',{},t(title)));
          for(const [id,message,variant] of entries){
            let binding=keys(id);
            if(variant?.startsWith('tool.')&&actions.keysOf(id).length){
              const toolKey=actions.keysOf(variant)[0];
              binding=(toolKey?label(toolKey):titles.get(variant))+' → '+binding;
            }
            if(variant==='heads'){
              const other='arrowHead.longer';
              if(!actions.keysOf(id).length||!actions.keysOf(other).length){
                column.append(row(id,binding,titles.get(id)!),row(other,keys(other),titles.get(other)!));
                continue;
              }
              binding=label(actions.keysOf(id).at(-1)!)+' / '+label(actions.keysOf(other).at(-1)!);
            }
            column.append(row(id,binding,t(message)));
          }
          columns.append(column);
        }
        legend.append(columns);
      }
    }
    function showTool(){
      const def=defs.find(d=>d.id===selected)!;
      const intro=h('div',{class:'keyboard-intro','data-binding':selected},h('strong',{},keys(selected)),h('span',{},def.description));
      gestures.replaceChildren(intro);
      for(const d of toolGestures(selected,defs)){
        gestures.append(h('details',{'data-binding':d.id},
          h('summary',{},h('strong',{},keys(d.id)),d.title),h('p',{},d.description)));
      }
      gestures.scrollTop=0;
    }
    function show(){
      heading.textContent=t(details?'keyboard.gestures':pending?'keyboard.draft':'keyboard.current');
      heading.classList.toggle('draft',pending&&!details);
      toggle.textContent=t(details?'keyboard.back':'keyboard.gestures');
      toggle.setAttribute('aria-expanded',String(details));
      layer.hidden=map.hidden=details;
      gestures.hidden=!details;
      if(details)showTool();else showMap();
    }
    layer.onchange=()=>{setZoom(false);showMap();};
    tool.onchange=()=>{selected=tool.value;details=true;show();};
    toggle.onclick=()=>{details=!details;show();};
    show();
  }
  return {keyboard,refresh};
}
