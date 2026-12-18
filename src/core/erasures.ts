// Неизменяемые следы ластика. Короткая маска по-прежнему обычный массив.
// При росте меняем только хвост. Завершённые блоки разделяются историей
// и передаются в Worker обычным structured clone, без методов и прототипов.
import { bboxIntersects, bboxUnion, matBBox, matMul, type BBox, type Mat } from './geom.ts';

type Mark = readonly number[];
export type ErasureList = readonly Mark[];
interface Block { readonly marks:ErasureList; readonly bounds:BBox }
export type Erasures = ErasureList | {
  readonly length:number;
  readonly blocks:readonly Block[];
  readonly tail:ErasureList;
};
/** Ограничение рабочего файла на один объект, общее для инструмента и кодека. */
export const MAX_ERASURES=500_000;
const BLOCK = 32;

/** Без внешней матрицы — рамка в локальных координатах объекта. */
export function markBounds(mark:Mark, matrix?:Mat):BBox {
  const [x,y,u,v,r,a,b,c,d,e,f]=mark;
  if(mark.length===11){
    const basis={a,b,c,d,e,f};
    matrix=matrix?matMul(matrix,basis):basis;
  }
  const bounds={minX:Math.min(x,u)-r,minY:Math.min(y,v)-r,maxX:Math.max(x,u)+r,maxY:Math.max(y,v)+r};
  return matrix?matBBox(matrix,bounds):bounds;
}

function block(marks:ErasureList):Block {
  let bounds=markBounds(marks[0]);
  for(let i=1;i<marks.length;i++)bounds=bboxUnion(bounds,markBounds(marks[i]));
  return {marks,bounds};
}

/** Собираем индекс только по проверенным отсчётам, не читаем рамки из файла. */
export function erasureMask(marks:ErasureList):Erasures {
  if(marks.length<=BLOCK)return marks;
  const blocks:Block[]=[];
  let i=0;
  for(;i+BLOCK<marks.length;i+=BLOCK)blocks.push(block(marks.slice(i,i+BLOCK)));
  return {length:marks.length,blocks,tail:marks.slice(i)};
}

export function appendErasure(mask:Erasures|undefined, mark:Mark):Erasures {
  if(!mask)return [mark];
  if(!('blocks' in mask))return erasureMask([...mask,mark]);
  const {length,blocks,tail}=mask;
  if(tail.length===BLOCK)return {length:length+1,blocks:[...blocks,block(tail)],tail:[mark]};
  return {length:length+1,blocks,tail:[...tail,mark]};
}

/** Прежний формат файлов и внешних вызовов. Порядок важен и на полупрозрачных краях. */
export function flatErasures(mask:Erasures):ErasureList;
export function flatErasures(mask?:Erasures):ErasureList|undefined;
export function flatErasures(mask?:Erasures):ErasureList|undefined {
  if(!mask||!('blocks' in mask))return mask;
  const marks:Mark[]=[];
  for(const block of mask.blocks)marks.push(...block.marks);
  marks.push(...mask.tail);
  return marks;
}

/** Весь след для OCR или блоки, которые могут задеть видимую часть холста. */
export function forEachErasure(mask:Erasures, visit:(mark:Mark)=>void, local?:BBox):void {
  if('blocks' in mask){
    for(const block of mask.blocks)if(!local||bboxIntersects(local,block.bounds))block.marks.forEach(visit);
    mask=mask.tail;
  }
  mask.forEach(visit);
}
