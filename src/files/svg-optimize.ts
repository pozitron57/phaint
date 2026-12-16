// Загружается в DocumentWorker для дополнительного сжатия или записи страниц PDF.
// Импортированные контуры и страницы PDF допускают короткую запись без подгонки кривых.
import { t } from '../core/language.ts';
import { optimize } from 'svgo/dist/svgo.browser.js';
import type { Config } from 'svgo';
import type { XastChild, XastElement, PathDataItem } from 'svgo/lib/types';
import { utf8Size, type SvgResult } from './file-stats.ts';
export {vectorizeEraserMasks} from './svg-eraser.ts';

// 12 знаков подавляют арифметический шум при переходе в относительные координаты.
// Не применяем матрицы, не заменяем кривые дугами, прямыми или кривыми меньшей степени.
const precisePaths={floatPrecision:12,applyTransforms:false,makeArcs:{threshold:0,tolerance:0},
  straightCurves:false,convertToQ:false,convertToZ:false,removeUseless:false};

// stringifyPathData в SVGO 3 склеивает «-.15 8e-7» в «-.158e-7».
// Берём рассчитанную геометрию и записываем числа с явными разделителями.
function safePathNumbers(node:XastElement):string {
  const path=(node as XastElement & {pathJS?:PathDataItem[]}).pathJS;
  if(!path)throw new Error(t('error.pdfPath'));
  let previous='',last='';
  return path.map(({command,args})=>{
    const prefix=previous===command&&!/[mz]/i.test(command)?'':command;
    if(prefix)last='';previous=command;
    const numbers=args.map(n=>{
      if(!Number.isFinite(n))throw new Error(t('error.pdfCoordinates'));
      const text=String(Number(n.toFixed(12))).replace(/^0\./,'.').replace(/^-0\./,'-.');
      // .15 и 8e-7 обязательно разделяем; .15 и .2 разделяет сама точка.
      const space=last&&text[0]!=='-'&&!(text[0]==='.'&&last.includes('.')&&!/[eE]/.test(last))?' ':'';
      last=text;return space+text;
    }).join('');
    return prefix+numbers;
  }).join('');
}

/** Только запись путей, созданных PDF-конвертером. Metadata формируется после обработки. */
export function compactPdfSvg(text:string):string {
  try{
    const result=optimize(text,{plugins:['removeEditorsNSData','cleanupAttrs',{
      name:'convertPathData',params:{...precisePaths,curveSmoothShorthands:false},
    },{
      name:'safePdfPathNumbers',fn:()=>({element:{enter(node){
        if(node.name==='path'&&node.attributes.d)node.attributes.d=safePathNumbers(node);
      }}}),
    }]}).data;
    return utf8Size(result)<utf8Size(text)?result:text;
  }catch{return text;}
}

// SVGO вынесет наследуемые атрибуты на общую группу. Непрозрачность и multiply
// останутся у каждого пути. Не переставляем объекты и не объединяем их геометрию.
const paint=['fill','fill-rule','stroke','stroke-width','stroke-linecap','stroke-linejoin'];
function groupPaint(node:XastElement,ids:ReadonlySet<string>):void {
  const children=node.children,out:XastChild[]=[];
  const path=(n:XastChild):n is XastElement=>n.type==='element'&&n.name==='path'&&ids.has(n.attributes.id);
  for(let i=0;i<children.length;){
    const first=children[i];let end=i+1;
    if(path(first)&&paint.some(k=>first.attributes[k]!==undefined)){
      while(end<children.length){
        const next=children[end];
        if(!path(next)||!paint.every(k=>first.attributes[k]===next.attributes[k]))break;
        end++;
      }
    }
    if(i===0&&end===children.length)return; // У всех путей уже есть общая группа.
    out.push(end===i+1?first:{type:'element',name:'g',attributes:{},children:children.slice(i,end)});
    i=end;
  }
  node.children=out;
}

/** Перед штатным профилем обрабатываем только внешние пути с известными id.
 * На следующих проходах id уже сняты. Остальные d скрыты только от convertPathData. */
function importedPaths(ids:ReadonlySet<string>):NonNullable<Config['plugins']> {
  const originals=new Map<XastElement,string>();
  return [{
    name:'selectImportedPaths',fn:(_root,_params,{multipassCount})=>({element:{enter(node){
      const {id,d}=node.attributes;
      if(d===undefined)return;
      originals.set(node,d);
      if(multipassCount||node.name!=='path'||!ids.has(id))delete node.attributes.d;
    },exit(node){
      if(!multipassCount&&node.name==='g'&&node.children.length>1)groupPaint(node,ids);
    }}}),
  },{
    name:'convertPathData',params:{...precisePaths,smartArcRounding:false,collapseRepeated:false},
  },{
    name:'restorePaths',fn:()=>{
      for(const [node,d] of originals){
        const converted=node.attributes.d;
        node.attributes.d=d;
        if(!converted)continue;
        try{
          const compact=safePathNumbers(node);
          if(compact&&compact.length<d.length)node.attributes.d=compact;
        }catch{ /* Если SVGO не вернул корректные координаты, оставляем исходный путь. */ }
      }
      originals.clear();
      return null;
    },
  }];
}

export function optimizeSvg(text:string,precision:number,preserveGeometry=false,finish=(svg:string)=>svg,imported?:ReadonlySet<string>):SvgResult {
  const original=finish(text),before=utf8Size(original);let candidate:string|undefined,after=Infinity,error='';
  const profiles=preserveGeometry?['precise']:['default','transforms',...(imported?.size?['precise']:[])];
  for(const profile of profiles){
    try{
      const paths=profile==='precise'&&imported?.size?importedPaths(imported):[];
      const next=optimize(text,{multipass:true,plugins:[...paths,{name:'preset-default',params:{floatPrecision:Math.max(3,precision),overrides:{
        removeViewBox:false,mergePaths:false, // Отдельные штрихи должны выбираться и без metadata.
        // У защищённых контуров уже проверена местная ошибка. Повторное округление,
        // замена Безье дугами или применение матриц отменили бы эту проверку.
        ...(profile==='precise'?{convertPathData:false,convertTransform:false,cleanupNumericValues:false,moveGroupAttrsToElems:false}
          :profile==='transforms'?{convertPathData:{applyTransforms:false},convertTransform:false}:{}),
      }}}]}).data;
      const complete=finish(next),bytes=utf8Size(complete);
      if(bytes<after){candidate=complete;after=bytes;}
    }catch(e){error=e instanceof Error?e.message:String(e);}
  }
  const used=candidate!==undefined&&after<before;
  return {text:used?candidate!:original,processing:{name:'SVGO',before,after:candidate===undefined?null:after,used,
    ...(candidate===undefined?{error}:{}),
  }};
}
