// Внешняя группа выбирается целиком кликом, рамкой и раздвижением, включая вложенные группы.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enclosedObjects, includeGroupMembers, selectionUnit, withoutOuterGroup } from '../src/core/groups.ts';
import { makeStroke } from '../src/core/types.ts';

test('пересечённая группа не распадается при раздвижении и выделении рамкой',()=>{
  const stroke=(id:number,y:number)=>makeStroke(id,id,0,y,Float32Array.of(0,0,3),'#315ca8');
  const top={...stroke(1,10),groups:['outer','inner']},bottom={...stroke(2,170),groups:['outer']};
  const loose=stroke(3,120),objects=[top,loose,bottom];
  assert.deepEqual(enclosedObjects(objects,o=>o.bbox.minY>60),[loose]);
  assert.deepEqual(enclosedObjects(objects,()=>true),objects);
  assert.deepEqual(includeGroupMembers([bottom],objects),[bottom,top]);
  assert.deepEqual(includeGroupMembers([bottom,top],objects),[bottom,top]);
  assert.equal(selectionUnit(withoutOuterGroup(top)),'inner');
  assert.equal(selectionUnit(withoutOuterGroup(bottom)),bottom.id);
});
