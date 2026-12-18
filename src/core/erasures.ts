// Неизменяемые следы ластика. Короткая маска по-прежнему обычный массив.
// При росте меняем только хвост. Завершённые блоки разделяются историей
// и передаются в Worker обычным structured clone, без методов и прототипов.
import { bboxIntersects, bboxUnion, matBBox, matMul, type BBox, type Mat } from './geom.ts';

type Mark = readonly number[];
export type ErasureList = readonly Mark[];
interface Block { readonly marks:ErasureList; readonly bounds:BBox }
interface Section { readonly blocks:readonly Block[]; readonly bounds:BBox }
interface BlockMask {
  readonly length:number;
  readonly sections:readonly Section[];
  readonly blocks:readonly Block[];
  readonly tail:ErasureList;
}
export type Erasures = ErasureList | BlockMask;
/** Ограничение рабочего файла на один объект, общее для инструмента и кодека. */
export const MAX_ERASURES=500_000;
const BLOCK = 32, SECTION = 64;

/** Без внешней матрицы — рамка в локальных координатах объекта. */
function markBounds(mark:Mark, matrix?:Mat):BBox {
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

// История разделяет готовые секции между снимками маски. Список секций
// копируем раз в 2 048 отсчётов, список блоков текущей секции — раз в 32.
function section(blocks:readonly Block[]):Section {
  let bounds=blocks[0].bounds;
  for(let i=1;i<blocks.length;i++)bounds=bboxUnion(bounds,blocks[i].bounds);
  return {blocks,bounds};
}

/** Собираем индекс только по проверенным отсчётам, не читаем рамки из файла. */
export function erasureMask(marks:ErasureList):Erasures {
  if(marks.length<=BLOCK)return marks;
  const sections:Section[]=[];
  let blocks:Block[]=[],i=0;
  for(;i+BLOCK<marks.length;i+=BLOCK){
    blocks.push(block(marks.slice(i,i+BLOCK)));
    if(blocks.length===SECTION){sections.push(section(blocks));blocks=[];}
  }
  return {length:marks.length,sections,blocks,tail:marks.slice(i)};
}

export function appendErasure(mask:Erasures|undefined, mark:Mark):Erasures {
  if(!mask)return [mark];
  if(!('blocks' in mask))return erasureMask([...mask,mark]);
  const {length,sections,blocks,tail}=mask;
  if(tail.length<BLOCK)return {length:length+1,sections,blocks,tail:[...tail,mark]};
  const next=[...blocks,block(tail)];
  if(next.length===SECTION)return {length:length+1,sections:[...sections,section(next)],blocks:[],tail:[mark]};
  return {length:length+1,sections,blocks:next,tail:[mark]};
}

function startsWith<T>(long:readonly T[],short:readonly T[]):boolean {
  return long===short||short.every((item,i)=>item===long[i]);
}

function markAt(mask:Erasures,index:number):Mark {
  if(!('blocks' in mask))return mask[index];
  const start=mask.length-mask.tail.length;
  if(index>=start)return mask.tail[index-start];
  const i=Math.floor(index/BLOCK);
  const blocks=mask.sections[Math.floor(i/SECTION)]?.blocks??mask.blocks;
  return blocks[i%SECTION].marks[index%BLOCK];
}

/** Точная мировая рамка добавленной части. Разные начала требуют полной перерисовки. */
export function addedMarkBounds(short:Erasures,long:Erasures,matrix:Mat):BBox|undefined {
  const before='blocks' in short?short:{sections:[],blocks:[],tail:short};
  const after='blocks' in long?long:{sections:[],blocks:[],tail:long};
  // При обычном движении общие все завершённые блоки. Сравниваем только хвост.
  const first=after.sections[before.sections.length]?.blocks??after.blocks;
  if(!startsWith(after.sections,before.sections)||!startsWith(first,before.blocks)
    ||!startsWith(first[before.blocks.length]?.marks??after.tail,before.tail))return;
  let bounds:BBox|undefined;
  for(let i=short.length;i<long.length;i++){
    const box=markBounds(markAt(long,i),matrix);
    bounds=bounds?bboxUnion(bounds,box):box;
  }
  return bounds;
}

/** Прежний формат файлов и внешних вызовов. Порядок важен и на полупрозрачных краях. */
export function flatErasures(mask:Erasures):ErasureList;
export function flatErasures(mask?:Erasures):ErasureList|undefined;
export function flatErasures(mask?:Erasures):ErasureList|undefined {
  if(!mask||!('blocks' in mask))return mask;
  const marks:Mark[]=[];
  for(const section of mask.sections)for(const block of section.blocks)marks.push(...block.marks);
  for(const block of mask.blocks)marks.push(...block.marks);
  marks.push(...mask.tail);
  return marks;
}

/** Весь след для OCR или блоки, которые могут задеть видимую часть холста. */
export function forEachErasure(mask:Erasures, visit:(mark:Mark)=>void, local?:BBox):void {
  if('blocks' in mask){
    const walk=(blocks:readonly Block[])=>{
      for(const block of blocks)if(!local||bboxIntersects(local,block.bounds))block.marks.forEach(visit);
    };
    for(const section of mask.sections)if(!local||bboxIntersects(local,section.bounds))walk(section.blocks);
    walk(mask.blocks);
    mask=mask.tail;
  }
  mask.forEach(visit);
}
