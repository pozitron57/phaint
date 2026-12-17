// Палитра скриншота. Допуск действует на каждый канал sRGB каждого пикселя,
// в том числе у редких цветных пометок на почти чёрно-белом листе.
interface Shade {
  r:number;g:number;b:number;
  minR:number;maxR:number;minG:number;maxG:number;minB:number;maxB:number;
}

const rgb=(pixels:Uint8ClampedArray,i:number)=>(pixels[i]<<16)|(pixels[i+1]<<8)|pixels[i+2];
const extreme=(color:number)=>color===0||color===0xffffff;

/** Первые 32 частых оттенка текста фиксируем. У остальных для каждого канала
 * хранится пересечение допустимых интервалов всех цветов группы. Сдвинуть
 * представителя можно только внутри этого пересечения. */
function palette(colors:number[],limit:number):Shade[]|undefined {
  const slots:Shade[]=[];
  for(const color of colors){
    const r=color>>>16,g=(color>>>8)&255,b=color&255;
    let best:Shade|undefined,distance=Infinity;
    for(const s of slots){
      if(r+limit<s.minR||r-limit>s.maxR||g+limit<s.minG||g-limit>s.maxG||b+limit<s.minB||b-limit>s.maxB)continue;
      const d=Math.max(Math.abs(s.r-r),Math.abs(s.g-g),Math.abs(s.b-b));
      if(d<distance){distance=d;best=s;}
    }
    if(!best){
      if(slots.length===256)return;
      const delta=slots.length<32?0:limit;
      slots.push({r,g,b,minR:r-delta,maxR:r+delta,minG:g-delta,maxG:g+delta,minB:b-delta,maxB:b+delta});
    }else{
      best.minR=Math.max(best.minR,r-limit);best.maxR=Math.min(best.maxR,r+limit);
      best.minG=Math.max(best.minG,g-limit);best.maxG=Math.min(best.maxG,g+limit);
      best.minB=Math.max(best.minB,b-limit);best.maxB=Math.min(best.maxB,b+limit);
      best.r=Math.max(best.minR,Math.min(best.maxR,best.r));
      best.g=Math.max(best.minG,Math.min(best.maxG,best.g));
      best.b=Math.max(best.minB,Math.min(best.maxB,best.b));
    }
  }
  return slots;
}

export function screenshotPalette(pixels:Uint8ClampedArray,quality:number) {
  const limit=Math.round((100-quality)*.4);
  const index=new Map<number,number>();
  // Гистограмма по сериям одинаковых пикселей. У сложного фона ограничиваем
  // число пробных оттенков и возвращаемся к обычному кодированию.
  for(let i=0;i<pixels.length;){
    const color=rgb(pixels,i),start=i;
    do{
      if(pixels[i+3]!==255)return;
      i+=4;
    }while(i<pixels.length&&rgb(pixels,i)===color);
    index.set(color,(index.get(color)??0)+(i-start)/4);
    if(index.size>(limit?8192:256))return;
  }
  // Чистый белый и чёрный не принимают соседей, чтобы тонкие линии и
  // последние полутоновые пиксели на контуре не сливались с фоном.
  const colors=[...index.keys()].filter(c=>!extreme(c)).sort((a,b)=>index.get(b)!-index.get(a)!);
  const shades=palette(colors,limit);
  if(!shades)return;
  // Белый получает индекс 0. На пустых строках байт фильтра тогда не
  // прерывает последовательность нулей при сжатии.
  const entries:number[]=[];
  for(const c of [0xffffff,0])if(index.has(c)){
    index.set(c,entries.length/3);entries.push(c&255,c&255,c&255);
  }
  const offset=entries.length/3;
  if(offset+shades.length>256)return;
  for(const s of shades)entries.push(s.r,s.g,s.b);
  // После сдвигов выбираем ближайший финальный оттенок для всего цвета.
  for(const color of colors){
    const r=color>>>16,g=(color>>>8)&255,b=color&255;
    let nearest=0,distance=Infinity;
    for(let i=0;i<shades.length;i++){
      const s=shades[i],d=Math.max(Math.abs(r-s.r),Math.abs(g-s.g),Math.abs(b-s.b));
      if(d<distance){nearest=i;distance=d;}
    }
    index.set(color,nearest+offset);
  }
  return {index,entries:new Uint8Array(entries)};
}
