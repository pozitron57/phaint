// При переносе R-дерево должно возвращать ровно те же объекты, что полный перебор.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import RBush from 'rbush';
import { Doc } from '../src/core/doc.ts';
import { bboxIntersects, bboxUnion, type BBox } from '../src/core/geom.ts';
import { History } from '../src/core/history.ts';
import { transformObject } from '../src/core/transform.ts';
import { makeImage, makeStroke, objectBounds, type Obj } from '../src/core/types.ts';

const drawing = (): Obj[] => Array.from({length: 400}, (_, i) => {
  const x = (i%20-10)*38.4, y = (Math.floor(i/20)-10)*41.1;
  return i%7 ? makeStroke(i+1,i+1,x,y,Float32Array.of(0,0,2,12,18,3),'#000')
    : makeImage(i+1,i+1,x,y,20,20,'image');
});
const move = (o: Obj, dx: number, dy: number) => transformObject(o,{a:1,b:0,c:0,d:1,e:dx,f:dy},true);

function check(doc: Doc, objects: Obj[]): void {
  assert.equal(doc.size, objects.length);
  const query = (b: BBox) => {
    const found = doc.query(b).sort((a,b)=>a.id-b.id);
    const expected = objects.filter(o=>bboxIntersects(o.bbox,b)).sort((a,b)=>a.id-b.id);
    assert.equal(found.length, expected.length);
    expected.forEach((o,i)=>assert.equal(found[i],o));
  };
  query({minX:-300,minY:-300,maxX:300,maxY:300});
  for (const o of objects) {
    assert.equal(doc.get(o.id),o);
    const {minX,minY,maxX,maxY} = o.bbox;
    query({minX,minY,maxX:minX,maxY:minY});
    query({minX:maxX,minY:maxY,maxX,maxY});
  }
}

test('общая рамка выделения включает прежние и новые положения, не меняя объекты', () => {
  const old = drawing(), moved = old.map(o => move(o, 2000.5, -52.25));
  for (const o of [...old, ...moved]) Object.freeze(o.bbox);
  assert.equal(objectBounds([], []), null);
  assert.deepEqual(objectBounds([], moved), moved.map(o => o.bbox).reduce(bboxUnion));
  assert.deepEqual(objectBounds(old, moved), [...old, ...moved].map(o => o.bbox).reduce(bboxUnion));
});

test('перенос всех объектов: границы ветвей точны после дробных сдвигов, Undo и Redo', () => {
  const doc = new Doc(), history = new History(doc), original = drawing();
  doc.replace(original);
  const states = [original];
  for (const [x,y] of [[4.8,0],[-.2,7.3],[1e6,-1e6]]) {
    const removed = states.at(-1)!.slice().reverse();
    const added = removed.map(o=>move(o,x,y));
    history.commit({added,removed});
    states.push(added);
    check(doc,added);
    assert.deepEqual([...doc.values()].map(o=>o.id),added.map(o=>o.id));
  }
  const bytes = history.bytes;
  for (let i=states.length-2;i>=0;i--) {assert.ok(history.undo());check(doc,states[i]);}
  for (let i=1;i<states.length;i++) {assert.ok(history.redo());check(doc,states[i]);}
  assert.equal(history.bytes,bytes);
  assert.equal(doc.topZ(),401);
  assert.equal(doc.nextId(),401);
});

test('после общего переноса доступны смена оформления, удаление, вставка и частичная перестройка', () => {
  const doc = new Doc(), original = drawing();
  doc.replace(original);
  const moved = original.map(o=>move(o,1000.4,-1990.7));
  doc.apply(moved,original);
  const styled = moved.map(o=>({...o,groups:['a']}));
  doc.apply(styled,moved);
  check(doc,styled);
  const replacement = makeImage(doc.nextId(),doc.topZ(),0,0,10,10,'new');
  doc.apply([replacement],[styled[0]]);
  check(doc,[replacement,...styled.slice(1)]);
  const part = styled.slice(1,301), next = part.map((o,i)=>move(o,-900,i%2?1000:2000));
  doc.apply(next,part);
  check(doc,[replacement,...next,...styled.slice(301)]);
  const before = [...doc.values()], changed = before.map((o,i)=>move(o,-i,i));
  doc.apply(changed,before);
  check(doc,changed);
});

test('перенос части документа сохраняет порядок и не перестраивает дерево при коротких сдвигах', ctx => {
  const doc = new Doc(), history = new History(doc), original = drawing();
  doc.replace(original);
  const load = ctx.mock.method(RBush.prototype, 'load');
  const fixed = original.filter(o => o.id % 2 === 0), selected = original.filter(o => o.id % 2).reverse();
  const moved = selected.map(o => move(o, 4.8, -.25));
  const verify = (tail: Obj[]) => {
    const expected = fixed.concat(tail);
    check(doc, expected);
    assert.deepEqual([...doc.values()].map(o => o.id), expected.map(o => o.id));
  };
  history.commit({removed:selected, added:moved});
  verify(moved);
  history.undo(); verify(selected);
  history.redo(); verify(moved);
  assert.equal(load.mock.callCount(), 0);

  // Две половины вперемежку больше не соседи. Одного пересчёта рамок мало.
  const far = moved.map(o => move(o, 1e5, -1e5));
  history.commit({removed:moved, added:far});
  verify(far);
  assert.equal(load.mock.callCount(), 1);
  history.undo(); verify(moved);
});
