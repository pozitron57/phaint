// Бюджет истории: непрерывная цепочка отмены, общие данные, Esc и освобождение Redo.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {History} from '../src/core/history.ts';
import {HistoryMemory} from '../src/core/history-memory.ts';
import {Doc} from '../src/core/doc.ts';
import {makeStroke,makeSvg} from '../src/core/types.ts';
const stroke=(id=1,n=256)=>makeStroke(id,id,0,0,new Float32Array(n*3).fill(2),'#000000');

test('история: версии D и F делят точки, строки и рамку с обычным обходом группы',()=>{
  const memory=new HistoryMemory();
  const pen=Object.freeze({...stroke(1,8),brush:'round' as const});
  const moved={...pen,ox:2,bbox:{...pen.bbox,minX:pen.bbox.minX+2,maxX:pen.bbox.maxX+2}};
  const nib={...moved,nibAngle:.2,nibAspect:.5};
  const grouped={...pen,groups:['g']};
  const record=(n:number)=>128+16*n;
  const shared=64+64+pen.pts.byteLength+3*48+2*(pen.color.length+pen.kind.length+pen.brush.length);
  memory.retain(pen);
  assert.equal(memory.bytes,shared+record(9)+record(4));
  memory.retain(moved);memory.retain(nib);memory.retain(grouped);
  const group=64+8+48+2;
  assert.equal(memory.bytes,shared+2*record(9)+record(11)+record(10)+2*record(4)+group);
  memory.release(pen);memory.release(moved);
  assert.equal(memory.bytes,shared+record(11)+record(10)+2*record(4)+group);
  memory.release(grouped);
  assert.equal(memory.bytes,shared+record(11)+record(4));
  memory.clear();memory.retain(nib);
  assert.equal(memory.bytes,shared+record(11)+record(4));
  memory.release(nib);assert.equal(memory.bytes,0);
});

test('история: частичные записи с kind=stroke и добавочные поля учитываются целиком',()=>{
  const pen=stroke(1,8),extra={data:'x'.repeat(1000)};
  const {bbox,...noBox}=pen,{ox,...noX}=pen,{minY,...partial}=bbox;
  for(const record of [{...noBox,extra},{...noX,extra},{...pen,bbox:{...partial,extra}},{...pen,extra}]){
    // Строка той же длины включает общий обход полей.
    const memory=new HistoryMemory(),general=new HistoryMemory();
    const nested={meta:record};
    memory.retain(nested);general.retain({meta:{...record,kind:'object'}});
    assert.equal(memory.bytes,general.bytes);
    memory.retain(extra);assert.equal(memory.bytes,general.bytes);
    memory.release(extra);memory.release(nested);assert.equal(memory.bytes,0);
  }
});

test('история: старые шаги удаляются по памяти, ближайшие Undo/Redo и номера состояния сохраняются',()=>{
  const doc=new Doc(),history=new History(doc,16000);let old=stroke();
  history.commit({added:[old],removed:[]});
  const states=new Map([[history.state,old]]);
  for(let i=0;i<30;i++){
    const next={...stroke(),ox:i};history.commit({added:[next],removed:[old]});old=next;states.set(history.state,old);
    assert.ok(history.bytes<=history.maxBytes);
  }
  const final=history.state,bytes=history.bytes;let count=0;
  while(history.undo()){assert.equal(doc.get(1),states.get(history.state));count++;}
  assert.ok(count>0&&count<30);assert.equal(history.bytes,bytes);
  while(history.redo())assert.equal(doc.get(1),states.get(history.state));
  assert.equal(history.state,final);history.clear();assert.equal(history.bytes,0);
});

test('история: переносы не считают общий буфер заново, разные виды Float32Array считают один ArrayBuffer',()=>{
  const doc=new Doc(),history=new History(doc,60000);let old=stroke(1,2048);
  history.commit({added:[old],removed:[]});
  for(let i=0;i<20;i++){
    const next={...old,ox:i,pts:new Float32Array(old.pts.buffer)};
    history.commit({added:[next],removed:[old]});old=next;
  }
  let count=0;while(history.undo())count++;
  assert.equal(count,21);assert.ok(history.bytes<60000);
});

test('история: Esc возвращает документ, Redo и расход памяти до большого незавершённого жеста',()=>{
  const doc=new Doc(),history=new History(doc,12000),a=stroke(),b=stroke(2);
  history.commit({added:[a],removed:[]});history.commit({added:[b],removed:[]});history.undo();
  const before=history.state,bytes=history.bytes,group={};let old=a;
  for(let i=0;i<10;i++){
    const next=stroke(1,6000);history.commit({added:[next],removed:[old]},group);old=next;
  }
  assert.ok(history.bytes>history.maxBytes);
  history.cancelGroup(group);assert.equal(doc.get(1),a);assert.equal(history.state,before);assert.equal(history.bytes,bytes);
  assert.ok(history.redo());assert.equal(doc.get(2),b);
});

test('история: после завершения жеста промежуточные массивы и прежний Redo освобождаются',()=>{
  const doc=new Doc(),history=new History(doc,20000),a=stroke(),b=stroke(2);
  history.commit({added:[a],removed:[]});history.commit({added:[b],removed:[]});history.undo();
  const group={};let old=a;
  for(let i=0;i<100;i++){const next=stroke();history.commit({added:[next],removed:[old]},group);old=next;}
  history.endGroup(group);assert.ok(history.bytes<15000);assert.equal(history.canRedo,false);
  history.undo();assert.equal(doc.get(1),a);history.redo();assert.equal(doc.get(1),old);
  history.clear();assert.equal(history.bytes,0);
});

test('история: одиночная огромная правка остаётся в документе, но не обходит бюджет',()=>{
  const doc=new Doc(),history=new History(doc,10000);let warning=false;history.onTrim=v=>warning=v;
  const svg=makeSvg(1,1,0,0,20,20,'x'.repeat(10000));
  history.commit({added:[svg],removed:[]});assert.equal(doc.get(1),svg);assert.equal(history.canUndo,false);
  assert.equal(history.bytes,0);assert.ok(warning);
  const small=stroke(2,8);history.commit({added:[small],removed:[]});assert.ok(history.undo());assert.equal(doc.get(1),svg);
});

test('длинный проход: история хранит только исходные и конечные объекты в порядке правок',()=>{
  const doc=new Doc(),history=new History(doc),group={};
  const originals=Array.from({length:200},(_,i)=>stroke(i+1,8));
  const final=originals.map(o=>({...o,id:o.id+200,color:'#123456'}));
  doc.replace(originals);
  for(const [i,o] of originals.entries()){
    const piece=stroke(o.id+200,100),other=stroke(o.id+400,100);
    history.commit({removed:[o],added:[piece,other]},group);
    history.commit({removed:[other,piece],added:[final[i]]},group);
  }
  history.endGroup(group);
  const direct=new History(new Doc());
  direct.commit({removed:originals,added:final});
  assert.equal(history.bytes,direct.bytes);
  assert.ok(history.undo());assert.deepEqual([...doc.values()],originals);
  assert.equal(history.canUndo,false);
  assert.ok(history.redo());assert.deepEqual([...doc.values()],final);
  assert.equal(history.bytes,direct.bytes);
});

test('уточнение контура во время следующего жеста не теряет его правки и Redo по Esc',()=>{
  const doc=new Doc(),history=new History(doc),a=stroke(),b=stroke(2),extra=stroke(3);
  doc.replace([a,b]);
  const mask={...a,erasures:[[1,1,2,2,3]]},cut=stroke(1,80),first={},second={};
  history.commit({removed:[a],added:[mask]},first);
  const after=history.state;
  history.commit({removed:[],added:[extra]});history.undo();
  const next=stroke(2,10),last=stroke(2,5);
  history.commit({removed:[b],added:[next]},second);
  history.commit({removed:[next],added:[last]},second);
  history.refineGroup(first,after,new Map([[1,o=>o===mask?cut:o]]));
  history.commit({removed:[last],added:[]},second);
  history.cancelGroup(second);
  assert.equal(doc.get(1),cut);assert.equal(doc.get(2),b);
  assert.ok(history.redo());assert.equal(doc.get(3),extra);
  history.undo();history.undo();assert.equal(doc.get(1),a);
  history.commit({removed:[b],added:[]});
  const direct=new History(new Doc());direct.commit({removed:[b],added:[]});
  assert.equal(history.bytes,direct.bytes);
});
