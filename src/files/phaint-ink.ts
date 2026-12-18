// Двоичные поля штрихов .phaint v2. Порядок в массиве объектов сохраняется
// и при одинаковом z. Параметры фигур, групп и масок остаются в JSON.
import { t } from '../core/language.ts';
import type { StrokeObj } from '../core/types.ts';

type Fields=Record<string,unknown>;
export const STROKE_BYTES=36; // Δid, Δz, ox, oy (Float64), число троек (Uint32)
export const SAMPLE_BYTES=12;

function damaged():never {throw new Error(t('error.documentDamaged'));}

// Ссылку разрешаем только на короткий набор скалярных полей. Повтор ссылки
// на массив масок или групп мог бы многократно увеличить объём после чтения.
const brushFields=new Set(['kind','color','brush','nibAngle','nibAspect','opacity','marker']);
function sharedBrush(item:Fields):boolean {
  return item.kind==='stroke'&&Object.keys(item).every(k=>{
    const v=item[k];
    // Сброшенные параметры (например, dash) JSON всё равно пропускает.
    return v===undefined||brushFields.has(k)&&(typeof v==='number'||typeof v==='boolean'||typeof v==='string'&&v.length<=16);
  });
}

export function strokeFields(objects:Fields[]):(Fields|number)[] {
  const first=new Map<string,number>();
  return objects.map((item,index)=>{
    if(item.kind!=='stroke')return item;
    const {id,z,ox,oy,pts,...style}=item;
    if(!sharedBrush(style))return style;
    const key=JSON.stringify(style),ref=first.get(key);
    if(ref!==undefined)return ref;
    // Уникальные стили сверх этого лимита просто записываем целиком.
    if(first.size<4096)first.set(key,index);
    return style;
  });
}

// Для каждой из 12 байтовых плоскостей отдельно группируем первые точки,
// концы, вторые, третьи и середину. При длине от 1 до 4 группы не пересекаются.
// При чтении предиктор видит уже восстановленные значения Float32.
// Сохраняем разности битовых представлений, включая знак нуля.
function inkPlanes(strokes:Float32Array[],planes:Uint8Array,read:boolean):void {
  const total=planes.length/SAMPLE_BYTES;
  let ends=0,seconds=0,thirds=0;
  for(const pts of strokes){
    if(pts.length>=6)ends++;
    if(pts.length>=9)seconds++;
    if(pts.length>=12)thirds++;
  }
  let first=0,last=strokes.length,second=last+ends,third=second+seconds,middle=third+thirds;
  const prediction=new Float32Array(1),bits=new Uint32Array(prediction.buffer);
  for(const pts of strokes){
    const words=new Uint32Array(pts.buffer,pts.byteOffset,pts.length);
    for(let i=0;i<pts.length;i+=3){
      const end=i===pts.length-3;
      const pos=i===0?first++:end?last++:i===3?second++:i===6?third++:middle++;
      for(let axis=0;axis<3;axis++){
        const k=i+axis,off=pos+axis*4*total;
        const prev=i?pts[k-3]:0,older=i>=6?pts[k-6]:0;
        // Координаты конца часто кратны шагу планшета. Толщина меняется
        // плавнее оси, у неё лучше предсказывается половина предыдущего шага.
        prediction[0]=axis===2?(i===3?prev:prev+.5*(prev-older)):(end?0:2*prev-older);
        if(read){
          let code=0;
          for(let b=0;b<4;b++)code|=planes[off+b*total]<<(8*b);
          words[k]=bits[0]+((code>>>1)^-(code&1));
        }else{
          const delta=(words[k]-bits[0])|0,code=(delta<<1)^(delta>>31);
          for(let b=0;b<4;b++)planes[off+b*total]=code>>>(8*b);
        }
      }
    }
  }
}

// Каждая позиция байта записи образует общую колонку. Для id и z сохраняем
// весь диапазон безопасных целых из readDocument, в том числе у импортов.
export function writeStrokes(strokes:StrokeObj[],block:Uint8Array):void {
  const row=new DataView(new ArrayBuffer(STROKE_BYTES));
  let id=0,z=0;
  strokes.forEach((s,i)=>{
    row.setFloat64(0,s.id-id,true);row.setFloat64(8,s.z-z,true);
    row.setFloat64(16,s.ox,true);row.setFloat64(24,s.oy,true);
    row.setUint32(32,s.pts.length/3,true);
    for(let j=0;j<STROKE_BYTES;j++)block[j*strokes.length+i]=row.getUint8(j);
    id=s.id;z=s.z;
  });
  inkPlanes(strokes.map(s=>s.pts),block.subarray(strokes.length*STROKE_BYTES),false);
}

export function readStrokes(objects:unknown[],count:number,block:Uint8Array):Fields[] {
  const row=new DataView(new ArrayBuffer(STROKE_BYTES)),strokes:Float32Array[]=[];
  const planes=block.subarray(count*STROKE_BYTES);
  let id=0,z=0,remaining=planes.length/SAMPLE_BYTES;
  const restored=objects.map((value,index)=>{
    const ref=typeof value==='number';
    if(ref&&(!Number.isInteger(value)||value<0||value>=index))damaged();
    const item=ref?objects[value]:value;
    if(!item||typeof item!=='object'||Array.isArray(item))damaged();
    const style=item as Fields;
    if(ref&&!sharedBrush(style))damaged();
    if(style.kind!=='stroke')return style;
    const i=strokes.length;
    if(i>=count||'pts' in style||'id' in style||'z' in style||'ox' in style||'oy' in style)damaged();
    for(let j=0;j<STROKE_BYTES;j++)row.setUint8(j,block[j*count+i]);
    const di=row.getFloat64(0,true),dz=row.getFloat64(8,true),length=row.getUint32(32,true);
    if(!Number.isSafeInteger(di)||!Number.isSafeInteger(dz)||!length||length>remaining)damaged();
    id+=di;z+=dz;remaining-=length;
    const pts=new Float32Array(length*3);strokes.push(pts);
    return {...style,id,z,ox:row.getFloat64(16,true),oy:row.getFloat64(24,true),pts};
  });
  if(remaining||strokes.length!==count)damaged();
  inkPlanes(strokes,planes,true);
  return restored;
}
