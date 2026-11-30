// Жесты настоящего пера на 9 500 штрихах и 500 стрелках. Цветная точка вне рядов
// позволяет проверить и движение, и очистку предыдущего положения внутри кадра.
const {app,test,generate}=window.__phaint;
const assert=(value,message)=>{if(!value)throw Error(message);};
app.settings.snapToGrid=false;app.settings.grid.enabled=false;
app.selectTool('arrow',false);await test.pen([[250,250,.5],[291,275,.5]],1);
const shape=[...app.doc.values()][0];app.doc.replace([]);app.history.clear();generate(10000,31);
const marker={x:-300,y:2800},color='#e211ca';
const originals=[...app.doc.values()].map((o,i)=>{
  if(i===1)return {...o,ox:marker.x,oy:marker.y,pts:Float32Array.of(0,0,96),color,
    bbox:{minX:marker.x-50,minY:marker.y-50,maxX:marker.x+50,maxY:marker.y+50}};
  if(i%20)return o;
  return {...shape,id:o.id,z:o.z,ox:o.ox,oy:o.oy,bbox:{minX:shape.bbox.minX-shape.ox+o.ox,minY:shape.bbox.minY-shape.oy+o.oy,
    maxX:shape.bbox.maxX-shape.ox+o.ox,maxY:shape.bbox.maxY-shape.oy+o.oy}};
});
app.doc.replace(originals);app.history.clear();app.view.restore({x:1850,y:2520,scale:.14,rotSteps:0});await test.idle();
const dot=app.view.toScreen(marker.x,marker.y),scene=document.querySelector('#scene').getContext('2d');
const isPink=p=>{
  const d=app.view.dpr,[r,g,b]=scene.getImageData(Math.round(p.x*d),Math.round(p.y*d),1,1).data;
  return r>170&&g<70&&b>145;
};
const round=n=>+n.toFixed(1),stats=frames=>{
  const f=[...frames].sort((a,b)=>a-b);
  return {median:round(f[Math.floor(f.length/2)]),p95:round(f[Math.floor(f.length*.95)]),max:round(f.at(-1))};
};
const pointer=(type,p)=>test.pointer(type,p.x,p.y,type==='pointerup'?0:.5);
const modes={};
for(const mode of ['move','rotate','resize','space','partial-space']){
  const space=mode.includes('space');
  if(space){app.selectTool('pen',false);test.key('KeyV',{metaKey:true,shiftKey:true});}
  else{app.selectTool('select',false);app.selection.selectAll();}
  await test.idle();
  const handles=app.selection?.handles()??[],center=handles.find(h=>h.name==='pivot')?.anchor;
  const corner=handles.find(h=>h.corner===0)?.point;
  const start=space?app.view.toScreen(950,mode==='space'?-60:2300):mode==='rotate'?handles.find(h=>h.name==='rotate').point:
    mode==='resize'?handles.find(h=>h.corner===2).point:{x:center.x-60,y:center.y-55};
  const state=app.history.state,frames=[];let point=start,target=dot;
  assert(isPink(dot),'исходная точка видна');
  pointer('pointerdown',start);let last=performance.now();
  for(let i=1;i<=26;i++){
    const angle=i*.093,step=Math.sin(angle);
    if(mode==='rotate'){
      const rotate=p=>({x:center.x+(p.x-center.x)*Math.cos(angle)-(p.y-center.y)*Math.sin(angle),
        y:center.y+(p.x-center.x)*Math.sin(angle)+(p.y-center.y)*Math.cos(angle)});
      point=rotate(start);target=rotate(dot);
    }else{
      const dx=space?0:mode==='resize'?-93*step:112*step,dy=107*step;
      point={x:start.x+dx,y:start.y+dy};
      const k=mode==='resize'?1+dx/(start.x-corner.x):1;
      target=mode==='resize'?{x:corner.x+(dot.x-corner.x)*k,y:corner.y+(dot.y-corner.y)*k}:{x:dot.x+dx,y:dot.y+dy};
    }
    pointer('pointermove',point);await test.frames();const now=performance.now();frames.push(now-last);last=now;
    if(i===14||i===26){
      assert(isPink(target)&&!isPink(dot),mode+' — точка следует за пером, прежняя позиция очищена');
      assert(app.doc.get(originals[1].id)===originals[1]&&app.history.state===state,'одна правка при отрыве');
    }
  }
  const up=performance.now();pointer('pointerup',point);const commitMs=performance.now()-up;await test.idle();
  modes[mode]={frames:stats(frames),commitMs:round(commitMs),settleMs:round(performance.now()-up)};
  assert(isPink(target)&&!isPink(dot),'точное положение после отрыва '+mode);
  if(mode==='rotate')await test.shot('rotated');
  app.undo();await test.idle();
  assert(originals.every(o=>app.doc.get(o.id)===o)&&isPink(dot),'один Undo возвращает всю группу '+mode);
}
app.selectTool('select',false);app.selection.selectAll();await test.idle();
const corners=app.selection.handles(),anchor=corners.find(h=>h.corner===0).point,corner=corners.find(h=>h.corner===2).point;
const smaller=p=>({x:anchor.x+(p.x-anchor.x)*.42,y:anchor.y+(p.y-anchor.y)*.42});
const edge=smaller(dot);edge.x+=5;
pointer('pointerdown',corner);pointer('pointermove',smaller(corner));
const deadline=performance.now()+8000;
while(!isPink(edge)&&performance.now()<deadline)await test.sleep(25);
assert(isPink(edge),'при неподвижном пере включённое сохранение толщины даёт точный контур');
pointer('pointerup',smaller(corner));await test.idle();assert(isPink(edge),'толщина после отрыва');
app.undo();await test.idle();
const start=performance.now();app.chooseColor('#ab3165');const event=performance.now()-start;await test.idle();
const recolor={eventMs:round(event),settleMs:round(performance.now()-start)};
assert([...app.doc.values()].every(o=>o.color==='#ab3165'),'цвет применился ко всему выделению');
app.undo();assert(originals.every(o=>app.doc.get(o.id)===o),'отмена смены цвета');
return {ok:true,count:originals.length,modes,recolor};
