// Разделение скриншота только по свободным полям. Работа в Worker за O(w·h),
// вспомогательная память — проекции строк и столбцов, без карты всех пикселей.
export interface PhotoRegion {x:number;y:number;width:number;height:number}

const MIN_SIDE=48;

/** После уменьшения белое поле может слегка потемнеть от соседней буквы. */
function white(p:Uint8ClampedArray,i:number):boolean {
  return p[i]>=252&&p[i+1]>=252&&p[i+2]>=252;
}

/** Пустой промежуток делится пополам между соседями. Не захватываем чужой
 * текст даже при двух фотографиях рядом, оставляем запас под фильтр JPEG. */
function bands(used:Uint8Array):[number,number][] {
  const result:[number,number][]=[];
  let start=0,end=0,margin=0;
  for(let i=0;i<=used.length;i++){
    if(i<used.length&&!used[i])continue;
    if(!end||i-end>=4||i===used.length){
      const gap=Math.min(8,(i-end)>>1);
      if(end-start>=MIN_SIDE)result.push([start-margin,end+gap]);
      start=i; margin=gap;
    }
    end=i+1;
  }
  return result;
}

const luma=(p:Uint8ClampedArray,i:number)=>(p[i]+2*p[i+1]+p[i+2])>>2;

/** У сглаженных букв тоже много оттенков, но они лежат на резких границах.
 * У фото яркость обычно меняется плавно по обеим осям. Для плотной фактуры
 * проверяем частоту изменений и заполненность прямоугольника. */
function photoInk(p:Uint8ClampedArray,w:number,x0:number,y0:number,x1:number,y1:number):number {
  let ink=0,soft=0,sharp=0,texture=0,shades=0,peak=0;
  const histogram=new Uint32Array(256);
  for(let y=y0;y<y1;y++){
    const before=ink;
    let stems=0;
    for(let x=x0,i=4*(w*y+x0);x<x1;x++,i+=4){
      if(white(p,i))continue;
      ink++;
      const g=luma(p,i);
      if(++histogram[g]===1)shades++;
      peak=Math.max(peak,histogram[g]);
      if(x===x0||y===y0)continue;
      const left=luma(p,i-4),dx=Math.abs(g-left),dy=Math.abs(g-luma(p,i-4*w));
      if(left>=245&&g<160)stems++;
      if(dx&&dy&&dx<48&&dy<48)soft++;
      if(dx>=80||dy>=80)sharp++;
      if(dx>=2&&dy>=2)texture++;
    }
    // Подпись вплотную к фото: в одной строке много резких переходов от фона к буквам.
    const row=ink-before;
    if(row<(x1-x0)*.8&&stems>=6&&stems>=row*.08)return 0;
  }
  const area=(x1-x0)*(y1-y0);
  // Однотонные значки с мягкой кромкой оставляем в палитре скриншота.
  if(ink<.08*area||shades<32||peak>.2*ink)return 0;
  if(soft>ink/3&&sharp<.2*ink||ink>.7*area&&texture>.7*ink)return ink;
  return 0;
}

/** undefined — произвольный растр, [] — скриншот без отдельного фото.
 * Для смешанных страниц оставляем только уверенно отделённые иллюстрации. */
export function screenshotRegions(pixels:Uint8ClampedArray,width:number,height:number):PhotoRegion[]|undefined {
  const rows=new Uint8Array(height),columns=new Uint8Array(width);
  let total=0;
  for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i+=4){
    if(pixels[i+3]!==255)return;
    if(!white(pixels,i)){rows[y]=1;total++;}
  }
  if(total>.6*width*height)return;

  const photos:PhotoRegion[]=[];
  let covered=0;
  for(const [top,bottom] of bands(rows)){
    columns.fill(0);
    for(let y=top;y<bottom;y++)for(let x=0,i=4*y*width;x<width;x++,i+=4){
      // Внутри полосы захватываем и самые бледные части иллюстрации по краям.
      if(pixels[i]+pixels[i+1]+pixels[i+2]!==765)columns[x]=1;
    }
    for(const [left,right] of bands(columns)){
      const ink=photoInk(pixels,width,left,top,right,bottom);
      if(!ink)continue;
      if(left<2||width-right<2||top<2||height-bottom<2)return;
      photos.push({x:left,y:top,width:right-left,height:bottom-top});
      covered+=ink;
    }
  }
  // Фото с белой рамкой без самостоятельного текста лучше кодировать целиком.
  if(covered&&total-covered<Math.max(64,total*.015))return;
  return photos;
}
