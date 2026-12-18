// Оценка в отдельном Worker диалога. Повторно считаем только изменившуюся
// часть рисунка. Кэш содержит числа, без копий SVG и сжатых растров.
import { isPdfPage, type Obj, type StrokeObj, type ImageObj } from '../core/types.ts';
import { exportSize, type DocumentData } from './codec.ts';
import type { ExportChoice } from './export.ts';
import { inkOptions, type SvgExportOptions } from './export-options.ts';
import { utf8Size } from './file-stats.ts';
import { inkFitBudget } from './ink-export.ts';
import { encodePhaint } from './phaint.ts';
import { phaintPng } from './phaint-png.ts';
import { serializeSvg } from './svg-export.ts';
import { encodeSvgz } from './svgz.ts';

type Volume={plain:number;gzip:number};

// Берём по одному штриху из каждой группы по длине. Иначе несколько
// длинных линий или точек могут сильно изменить прогноз при экспорте.
function sample<T>(ordered:T[],count:number):T[] {
  return ordered.length<=count?ordered:Array.from({length:count},(_,i)=>ordered[Math.floor((i+.5)*ordered.length/count)]);
}

type Part={kind:'ink'|'exact'|'assets'|'artwork'|'pages';objects:Obj[];factor:number};

// Отношение объёма путей Skia в PDF к gzip тех же путей SVG. В SVG координаты
// относительные, в PDF полные. Замеры на коротких образцах и конспектах дают
// 1,6 для самой выборки и около 2 для остального листа. Исходные контуры
// с нажимом содержат много квадратичных дуг, которые Skia переводит в кубические.
function pdfInkFactor(options:SvgExportOptions,factor:number):number {
  const {inkMode,inkTolerance}=inkOptions(options);
  if(!inkTolerance)return inkMode==='pressure'?3.8:1.6;
  return 2-.4/factor;
}

export class ExportEstimator {
  private readonly data:DocumentData;
  private readonly parts:Part[]=[];
  private readonly pages:number;
  private readonly cache=new Map<string,Volume>();

  constructor(data:DocumentData){
    this.data=data;
    const strokes:StrokeObj[]=[],artwork:Obj[]=[],pages:Obj[]=[];
    const images=new Map<string,ImageObj[]>();
    for(const o of data.objects){
      if(o.kind==='stroke'&&!o.shape&&!o.marker)strokes.push(o);
      else if(isPdfPage(o))pages.push(o);
      else if(o.kind==='image'){
        const copies=images.get(o.source);
        if(copies)copies.push(o);else images.set(o.source,[o]);
      }else artwork.push(o);
    }
    this.pages=pages.length||data.pdfPaper?.length||1;
    const add=(kind:Part['kind'],items:Obj[],limit:number)=>{
      if(!items.length)return;
      const objects=sample(items,limit);
      this.parts.push({kind,objects,factor:items.length/objects.length});
    };
    const fits=inkFitBudget(),compact:StrokeObj[]=[],exact:StrokeObj[]=[];
    for(const o of strokes.sort((a,b)=>a.z-b.z)){
      (fits(o.pts.length/3)?compact:exact).push(o);
    }
    const byLength=(a:StrokeObj,b:StrokeObj)=>a.pts.length-b.pts.length;
    add('ink',compact.sort(byLength),48);
    add('exact',exact.sort(byLength),24);
    add('artwork',artwork,384);
    add('pages',pages,3);
    if(images.size){
      // В файле повторы делят одни пиксели. В выборку включаем все
      // экземпляры выбранного источника с их разными матрицами и масками.
      const sets=[...images.values()].sort((a,b)=>a[0].source.length-b[0].source.length);
      const subset=sample(sets,6);
      this.parts.push({kind:'assets',objects:subset.flat(),factor:sets.length/subset.length});
    }
  }

  async original():Promise<number>{
    const data=this.data;
    let size=data.pdf?.data.length??0,points=0;
    const images=new Set<string>();
    for(const o of data.objects){
      if(o.kind==='stroke')points+=o.pts.length/3;
      else if(o.kind==='image'&&!o.pdfPage&&!images.has(o.source)){images.add(o.source);size+=o.source.length;}
      else if(o.kind==='svg')size+=o.source.length*.4;
      else if(o.kind==='vector')size+=o.d.length*.45;
    }
    // Не собираем второй многомегабайтный документ ради подписи.
    const fallback=Math.round(200+size*.75+points*9+data.objects.length*32);
    if(fallback>8_000_000||data.objects.length>10000)return fallback;
    try{return (await encodePhaint(data,phaintPng)).length;}catch{return fallback;}
  }

  private async cached(key:string,compute:()=>Promise<Volume>){
    const value=this.cache.get(key);
    if(value)return value;
    const result=await compute();
    if(this.cache.size>=64)this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key,result);
    return result;
  }

  async vector(choice:ExportChoice):Promise<number>{
    const pdf=choice.format==='pdf';
    // Коэффициенты для PDF получены с обычным gzip Chromium.
    const measure=async(text:string):Promise<Volume>=>({
      plain:utf8Size(text),gzip:(await encodeSvgz(text,pdf?'platform':'compact')).length,
    });
    const options:SvgExportOptions=pdf?{...choice.pdf,editable:false,grid:'paths',vectorMasks:true}:choice.svg;
    const grid={...this.data.grid,save:choice.includeGrid};
    const {x,y,width,height}=exportSize({...this.data,grid});
    const exportBounds={minX:x,minY:y,maxX:x+width,maxY:y+height};
    const whiteBackground=!pdf&&choice.svgWhiteBackground;
    const base={...this.data,grid,exportBounds,whiteBackground,svgVersion:choice.svgVersion,exportOptions:options,pdf:undefined};
    const packed=pdf||options.gzip;
    const length=(v:Volume)=>packed?v.gzip:v.plain;
    const frame=await this.cached(JSON.stringify(['frame',pdf,choice.svgVersion,grid.save,whiteBackground,options.svgo]),
      async()=>measure((await serializeSvg({...base,objects:[]},!pdf)).text));
    let total=length(frame);
    // Вычитаем обрамление до экстраполяции. Рамка и сетка уже учтены.
    const doc={...base,whiteBackground:false,grid:{...grid,save:false}};
    const style=[pdf,choice.svgVersion,options.svgo];
    const empty=await this.cached(JSON.stringify(['empty',...style]),
      async()=>measure((await serializeSvg({...doc,objects:[]},!pdf)).text));
    for(const {kind,objects,factor} of this.parts){
      if(pdf&&kind==='pages')continue;
      const ink=kind==='ink'||kind==='exact';
      const exportOptions=kind==='exact'?{...options,inkTolerance:0}:options;
      const parameters=ink?inkOptions(exportOptions):kind==='assets'?
        [options.imageMode,options.imageMaxSide,options.imageQuality]:null;
      const part=await this.cached(JSON.stringify([kind,...style,parameters]),async()=>{
        const pdfSource=kind==='pages'?this.data.pdf:undefined;
        return measure((await serializeSvg({...doc,objects,pdf:pdfSource,exportOptions},!pdf)).text);
      });
      const expansion=pdf&&ink?pdfInkFactor(exportOptions,factor):1;
      total+=factor*expansion*Math.max(0,length(part)-length(empty));
    }
    if(pdf)total+=1200+(choice.pdf.layout==='pages'?this.pages:1)*350+(this.data.pdf?.data.length??0)*.75;
    return Math.max(1,Math.round(total));
  }
}
