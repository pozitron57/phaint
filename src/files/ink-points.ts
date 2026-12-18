// Точное хранение редактируемой оси D/F. Вдоль каждой координаты и толщины
// предсказываем продолжение предыдущего шага. Разность битовых представлений
// обратима даже для −0. Deflate видит повторные проходы независимо от нажима.
import { deflateSync, inflateSync } from 'fflate';

const STRIDE = 3 * Float32Array.BYTES_PER_ELEMENT;

export function packInkPoints(pts:Float32Array):Uint8Array|undefined {
  const count=pts.length/3;
  if(count<64)return;
  const planes=new Uint8Array(pts.byteLength);
  writeInkPlanes(pts,planes,0);
  const packed=deflateSync(planes,{level:4});
  // Обычная metadata уже сжимается целиком. Вводим отдельный поток только
  // при существенном выигрыше, учитывая длину и формат его полей.
  if(packed.length+20<pts.byteLength*.65)return packed;
}

/** У SVG и резервных копий 12 плоскостей на штрих. Формат .phaint v3 описан в phaint-ink.ts. */
export function writeInkPlanes(pts:Float32Array,planes:Uint8Array,offset:number):void {
  const total=planes.length/STRIDE,count=pts.length/3;
  const words=new Uint32Array(pts.buffer,pts.byteOffset,pts.length);
  const prediction=new Float32Array(1),bits=new Uint32Array(prediction.buffer);
  for(let axis=0;axis<3;axis++){
    let previous=0,older=0;
    for(let i=0;i<count;i++){
      const at=3*i+axis;
      prediction[0]=2*previous-older;
      const delta=(words[at]-bits[0])|0,code=(delta<<1)^(delta>>31);
      for(let j=0;j<4;j++)planes[(4*axis+j)*total+offset+i]=code>>>(8*j);
      older=previous;previous=pts[at];
    }
  }
}

export function unpackInkPoints(packed:Uint8Array,count:number):Float32Array {
  // Вызывающий код уже проверил суммарный предел документа. Один запасной байт
  // отличает переполненный поток от записи ровно заявленного числа отсчётов.
  const length=count*STRIDE;
  const planes=inflateSync(packed,{out:new Uint8Array(length+1)});
  if(planes.length!==length)throw new Error('Invalid ink sample count');
  return readInkPlanes(planes,0,count);
}

export function readInkPlanes(planes:Uint8Array,offset:number,count:number):Float32Array {
  const total=planes.length/STRIDE;
  if(!Number.isInteger(total)||!Number.isInteger(offset)||offset<0||!Number.isInteger(count)||count<1||offset+count>total)
    throw new Error('Invalid ink sample count');
  const pts=new Float32Array(3*count),words=new Uint32Array(pts.buffer);
  const prediction=new Float32Array(1),bits=new Uint32Array(prediction.buffer);
  for(let axis=0;axis<3;axis++){
    let previous=0,older=0;
    for(let i=0;i<count;i++){
      const at=3*i+axis;
      let code=0;
      for(let j=0;j<4;j++)code|=planes[(4*axis+j)*total+offset+i]<<(8*j);
      prediction[0]=2*previous-older;
      words[at]=bits[0]+((code>>>1)^-(code&1));
      older=previous;previous=pts[at];
    }
  }
  return pts;
}
