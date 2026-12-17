// В экспортной копии один скриншот может состоять из PNG и нескольких JPEG.
// В SVG слои пользуются общей системой координат, обрезкой и маской. При чтении
// собственного SVG в Worker собираем из них одну картинку для X, OCR и ластика.
import { base64 } from './binary.ts';
import { t } from '../core/language.ts';
import { MAX_IMAGE_SIDE } from './export-options.ts';
import type { PhotoRegion } from './photo-regions.ts';

export const MAX_IMAGE_PIXELS=16_000_000;
export const MAX_PHOTOS=16;
export interface ImageLayers {
  width:number;
  height:number;
  background:string;
  photos:(PhotoRegion & {source:string})[];
}

export function imageMarkup(width:number|string,height:number|string,href:string,source:string,layers?:ImageLayers):string {
  if(!layers)return `<image width="${width}" height="${height}" ${href}="${source}"/>`;
  const {width:w,height:h,background,photos}=layers;
  const piece=(x:number,y:number,width:number,height:number,url:string)=>
    `<image x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="none" ${href}="${url}"/>`;
  return `<svg width="${width}" height="${height}" viewBox="0 0 ${w} ${h}">`+
    piece(0,0,w,h,background)+photos.map(p=>piece(p.x,p.y,p.width,p.height,p.source)).join('')+'</svg>';
}

export function imageBytes(source:string):Uint8Array<ArrayBuffer> {
  const raw=atob(source.slice(source.indexOf(',')+1)),bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  return bytes;
}

function invalid():never {throw new Error(t('error.image'));}

/** Читаем исключительно свои элементы с локальными данными. Не исполняем
 * вложенный SVG, не разрешаем внешние ссылки или произвольные трансформации. */
export function parseLayers(content:string):ImageLayers {
  const view=/ viewBox="0 0 (\d{1,5}) (\d{1,5})">/.exec(content);
  if(!view)invalid();
  const width=Number(view[1]),height=Number(view[2]);
  if(!width||!height||width>MAX_IMAGE_SIDE||height>MAX_IMAGE_SIDE||width*height>MAX_IMAGE_PIXELS)invalid();
  const layer=/<image x="(\d{1,5})" y="(\d{1,5})" width="(\d{1,5})" height="(\d{1,5})" preserveAspectRatio="none" (?:xlink:)?href="(data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+)"\/>/y;
  layer.lastIndex=view.index+view[0].length;
  let background='',remaining=width*height;
  const photos:ImageLayers['photos']=[];
  while(!content.startsWith('</svg>',layer.lastIndex)){
    const match=layer.exec(content);
    if(!match)invalid();
    const x=Number(match[1]),y=Number(match[2]),w=Number(match[3]),h=Number(match[4]),source=match[5];
    if(!background){
      if(x||y||w!==width||h!==height||!source.startsWith('data:image/png;'))invalid();
      background=source;
    }else{
      remaining-=w*h;
      if(!w||!h||x+w>width||y+h>height||remaining<0||!source.startsWith('data:image/jpeg;')||photos.length>=MAX_PHOTOS)invalid();
      photos.push({x,y,width:w,height:h,source});
    }
  }
  if(!photos.length)invalid();
  return {width,height,background,photos};
}

export async function flattenLayers(content:string):Promise<string> {
  const {width,height,background,photos}=parseLayers(content);
  const surface=new OffscreenCanvas(width,height);
  try{
    const ctx=surface.getContext('2d');
    if(!ctx)invalid();
    ctx.imageSmoothingQuality='high';
    for(const entry of [{source:background,x:0,y:0,width,height},...photos]){
      const {x,y,width:w,height:h,source}=entry;
      const bytes=imageBytes(source),png=source===background;
      if(png?bytes[0]!==137||bytes[1]!==80:bytes[0]!==255||bytes[1]!==216)invalid();
      const img=await createImageBitmap(new Blob([bytes],{type:png?'image/png':'image/jpeg'}));
      try{
        if(img.width>w||img.height>h||png&&(img.width!==w||img.height!==h))invalid();
        ctx.drawImage(img,x,y,w,h);
      }finally{img.close();}
    }
    const blob=await surface.convertToBlob({type:'image/png'});
    return 'data:image/png;base64,'+base64(new Uint8Array(await blob.arrayBuffer()));
  }finally{surface.width=surface.height=1;}
}
