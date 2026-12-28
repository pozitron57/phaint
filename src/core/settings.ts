// Настройки инструментов и интерфейса. Старые файлы настроек дополняются новыми значениями.
import { isLanguage, type Language } from './language.ts';
import { DEFAULT_PEN, DEFAULT_FOUNTAIN, DEFAULT_PREDICTION, PEN_MIN, PEN_CURVE_LIMIT, broadFactor, penLimit, penRange, setPenRange, thinRatio, type FountainSettings, type PenSettings } from './brush.ts';
import { DEFAULT_ARROW_HEAD, DEFAULT_GAMMA, MIN_GAMMA, MAX_GAMMA, type ArrowHeadStyle, type ShapeKind } from './shapes.ts';
import { validCombo, normalizeCombo } from './actions.ts';
import { DEFAULT_GRID_STEP } from './snap.ts';
import { defaultExportSettings, normalizeExportSettings, type ExportSettings } from '../files/export-options.ts';
import { DEFAULT_SVG_VERSION, isSvgVersion, type SvgVersion } from '../files/svg-version.ts';
export interface SharedSettings { language?:Language; saveSvgVersion?:SvgVersion; svgVersion?:SvgVersion; startFullscreen?:boolean }
export function sharedSettings(raw:unknown):SharedSettings {
  const value=raw as SharedSettings|null;
  return {...(isLanguage(value?.language)?{language:value.language}:{}),
    ...(typeof value?.startFullscreen==='boolean'?{startFullscreen:value.startFullscreen}:{}),
    ...(isSvgVersion(value?.saveSvgVersion)?{saveSvgVersion:value.saveSvgVersion}:{}),
    ...(isSvgVersion(value?.svgVersion)?{svgVersion:value.svgVersion}:{})};
}
export interface GridSettings { enabled:boolean; step:number; save?:boolean }
export interface InkStyle { color:string; dashed:boolean; dotted:boolean; dotSpacing:number; dashLength:number; dashGap:number; round:boolean }
export interface InkSettings extends InkStyle { width:number }
export type DrawingTool = 'pen' | 'fountain' | 'marker' | ShapeKind;
export interface Settings {
  version:number;
  language:Language|null;
  saveSvgVersion:SvgVersion;
  /** Последняя версия в экспорте. Прежние профили хранят здесь общий выбор. */
  svgVersion:SvgVersion;
  startFullscreen:boolean;
  stylePerTool:boolean;
  sharedStyle:InkStyle;
  writingTool:'pen'|'fountain';
  pen:PenSettings & InkSettings;
  fountain:FountainSettings & InkSettings;
  line:InkSettings;
  arrow:InkSettings & Required<ArrowHeadStyle> & {both:boolean; doubleHead:Required<ArrowHeadStyle>};
  coordinates:InkStyle & Required<ArrowHeadStyle>;
  ellipse:InkSettings;
  rectangle:InkSettings & {cornerRound:number;filled:boolean};
  sine:InkSettings & {amplitude:number;period:number};
  parabola:InkSettings;
  hyperbola:InkSettings & {gamma:number};
  adiabat:InkStyle;
  marker:InkSettings & {opacity:number};
  eraser:{width:number;original:boolean};
  selection:{keepWidth:boolean};
  palette:string[];
  colorCycle:string[];
  customColor:string;
  grid:GridSettings;
  snapToGrid:boolean;
  snapToCellMidpoints:boolean;
  snapToCellCenters:boolean;
  snapToImages:boolean;
  input:{predict:boolean};
  ui:{toolbar:boolean;debug:boolean};
  keys:Record<string,string[]>;
  export:ExportSettings;
}
export const QUICK_COLORS={blue:'#315ca8',red:'#c9514e',green:'#79ad65'};
const MAX_HEAD_SETTING=30;
export const PALETTE=[QUICK_COLORS.blue,QUICK_COLORS.green,QUICK_COLORS.red,'#000000','#ffffff','#cf914d','#946bb0'];
export const DEFAULT_COLOR_CYCLE=PALETTE.slice(0,3);
const style=():InkStyle=>({color:PALETTE[0],dashed:false,dotted:false,dotSpacing:3,dashLength:4,dashGap:3,round:true});
const ink=():InkSettings=>({width:2.6,...style()});
export function defaultSettings():Settings {
  return {version:18,writingTool:'pen',language:null,startFullscreen:false,
    saveSvgVersion:DEFAULT_SVG_VERSION,svgVersion:DEFAULT_SVG_VERSION,
    stylePerTool:false,sharedStyle:style(),coordinates:{...style(),...DEFAULT_ARROW_HEAD},adiabat:style(),
    fountain:{...style(),...DEFAULT_FOUNTAIN},pen:{...style(),...DEFAULT_PEN},
    line:ink(),arrow:{...ink(),...DEFAULT_ARROW_HEAD,both:false,doubleHead:{...DEFAULT_ARROW_HEAD}},ellipse:ink(),
    rectangle:{...ink(),cornerRound:0,filled:false},
    sine:{...ink(),amplitude:72,period:192},parabola:ink(),hyperbola:{...ink(),gamma:DEFAULT_GAMMA},marker:{...ink(),width:48,color:PALETTE[1],opacity:.5},
    eraser:{width:24,original:false},selection:{keepWidth:true},palette:[...PALETTE],colorCycle:[...DEFAULT_COLOR_CYCLE],customColor:'#ffffff',
    grid:{enabled:true,step:DEFAULT_GRID_STEP,save:true},
    snapToGrid:true,snapToCellMidpoints:true,snapToCellCenters:false,snapToImages:true,
    input:{predict:DEFAULT_PREDICTION},ui:{toolbar:true,debug:false},keys:{},export:defaultExportSettings()};
}
// В v17 у F были два набора параметров письма с общим цветом и рисунком линии.
// Сохраняем активный набор. Нетронутое обычное перо получает новые начальные значения.
function migrateNib(nib: FountainSettings, script?: {enabled?: boolean}): void {
  if (script?.enabled === true) {
    const active = {...DEFAULT_FOUNTAIN};
    merge(active, script);
    Object.assign(nib, active);
    return;
  }
  const {min, max} = penRange(nib);
  if (min === 2.2 && max === 9 && Math.abs(thinRatio(nib) - .18) < 1e-9 &&
      nib.slant === 15 && nib.smoothing === .41 && nib.curve === .16) {
    Object.assign(nib, DEFAULT_FOUNTAIN);
  }
}

export function mergeSettings(raw:unknown):Settings {
  const base=defaultSettings(),profile=raw as (Partial<Settings> & {calligraphy?:{enabled?:boolean}})|null;
  const version=profile?.version??0;
  // До версии 13 координаты брали головки у одиночной стрелки. Свои сохранённые поля имеют приоритет.
  merge(base.sharedStyle,profile?.pen);merge(base.coordinates,profile?.arrow);merge(base.adiabat,profile?.hyperbola);
  // До версии 12 у стрелок был один набор головок. Обе копии начинают с прежних значений.
  merge(base.arrow.doubleHead,profile?.arrow);
  // У прежнего флажка был один пресет на два инструмента. Его общие поля
  // становятся начальными значениями пера; дальше оба пресета сохраняются отдельно.
  if(version<15){
    merge(base.fountain,{...profile?.pen,smoothing:base.fountain.smoothing});
    if((profile?.pen as {fountain?:boolean}|undefined)?.fountain===true)base.writingTool='fountain';
  }
  merge(base,raw);base.version=18;
  if(version===17)migrateNib(base.fountain,profile?.calligraphy);
  if(base.writingTool!=='fountain')base.writingTool='pen';
  base.pen.speed=Math.max(0,Math.min(1,base.pen.speed));
  base.fountain.contrast=Math.max(0,Math.min(1,base.fountain.contrast));
  base.fountain.slant=Math.max(-45,Math.min(45,base.fountain.slant));
  // До v17 жёсткости у пера не было. Сохраняем толщину при половине нажима
  // для прежней степени 1,2 на шкале от линейной до кубической кривой.
  if(version<17 && (profile?.fountain || version<15 && profile?.pen)){
    base.fountain.curve=PEN_CURVE_LIMIT*(.5-.5**1.2)/(.5-.5**3);
  }
  for(const brush of [base.pen,base.fountain]){
    brush.smoothing=Math.max(0,Math.min(1,brush.smoothing));
    brush.pressure=Math.max(0,Math.min(1,brush.pressure));
    brush.curve=Math.max(-PEN_CURVE_LIMIT,Math.min(PEN_CURVE_LIMIT,brush.curve));
    // У старых профилей минимум был ограничен 12 % базовой толщины.
    if(version<(brush===base.pen?16:17)){
      brush.width=Math.max(.3,Math.min(60,brush.width));
      const width=brush.width*broadFactor(brush);
      if(brush.pressure>.88)setPenRange(brush,.12*width,width*(1+brush.pressure));
    }
    const {min,max}=penRange(brush);
    if(min<PEN_MIN||max>penLimit(brush))setPenRange(brush,min,max);
  }
  const cycle=Array.isArray(profile?.colorCycle)
    ?profile.colorCycle.filter(color=>typeof color==='string'&&/^#[\da-f]{6}$/i.test(color)).map(color=>color.toLowerCase()):[];
  base.colorCycle=cycle.length?cycle:[...DEFAULT_COLOR_CYCLE];
  base.language=isLanguage(profile?.language)?profile.language:null;
  base.saveSvgVersion=isSvgVersion(profile?.saveSvgVersion)?profile.saveSvgVersion:DEFAULT_SVG_VERSION;
  base.svgVersion=isSvgVersion(profile?.svgVersion)?profile.svgVersion:DEFAULT_SVG_VERSION;
  // Новые исходные размеры один раз применяются и к прежнему профилю, в его клетках.
  if(!raw||typeof raw!=='object'||Number((raw as {version?:number}).version??0)<10){
    const step=base.grid.step>0?base.grid.step:DEFAULT_GRID_STEP;
    base.sine.amplitude=3*step;base.sine.period=8*step;
  }
  if(!raw||typeof raw!=='object'||Number((raw as {version?:number}).version??0)<9)base.grid.save=true;
  if(!/^#[\da-f]{6}$/i.test(base.customColor))base.customColor='#ffffff';
  if(!raw||typeof raw!=='object'||Number((raw as {version?:number}).version??0)<8)base.input.predict=false;base.palette=[...PALETTE];
  const old:Record<string,string>={'#3f6fb5':PALETTE[0],'#4d9160':PALETTE[1],'#2f3136':'#000000'};
  for(const id of ['sharedStyle','pen','fountain','line','arrow','coordinates','ellipse','rectangle','sine','parabola','hyperbola','adiabat','marker'] as const){
    const b=base[id];if('width' in b&&id!=='pen'&&id!=='fountain')b.width=Math.min(id==='marker'?240:60,Math.max(.3,b.width));
    if((profile?.version??0)<14)b.color=old[b.color]??b.color;
    if(!/^#[\da-f]{6}$/i.test(b.color))b.color=PALETTE[0];
    b.dashLength=Math.min(40,Math.max(.5,b.dashLength));b.dashGap=Math.min(40,Math.max(.5,b.dashGap));
    b.dotSpacing=Math.min(20,Math.max(1.25,b.dotSpacing));
  }
  base.marker.opacity=Math.min(1,Math.max(.05,base.marker.opacity));
  base.rectangle.cornerRound=Math.min(1,Math.max(0,base.rectangle.cornerRound));
  base.sine.period=Math.min(2000,Math.max(12,base.sine.period));base.sine.amplitude=Math.min(1000,Math.max(0,base.sine.amplitude));
  base.hyperbola.gamma=Math.min(MAX_GAMMA,Math.max(MIN_GAMMA,base.hyperbola.gamma));
  for (const head of [base.arrow,base.arrow.doubleHead,base.coordinates]) {
    head.headLength=Math.min(MAX_HEAD_SETTING,Math.max(1,head.headLength));head.headWidth=Math.min(MAX_HEAD_SETTING,Math.max(1,head.headWidth));
    head.headRound=Math.min(1,Math.max(0,head.headRound));
    if(head.headType!=='filled')head.headType='open';
  }
  base.eraser.width=Math.min(120,Math.max(2,base.eraser.width));
  normalizeExportSettings(base.export,raw&&typeof raw==='object'?(raw as {export?:unknown}).export:undefined);
  // Прежний общий флажок переносится в экспорт один раз. Затем выборы независимы.
  const exported=raw&&typeof raw==='object'?(raw as {export?:Record<string,unknown>}).export:undefined;
  if(!exported||typeof exported!=='object'||typeof exported.includeGrid!=='boolean')base.export.includeGrid=base.grid.save!==false;
  if(raw&&typeof raw==='object'){
    const keys=(raw as {keys?:unknown}).keys;
    if(keys&&typeof keys==='object')for(const [id,list] of Object.entries(keys))if(/^[a-z][A-Za-z0-9.+_-]{0,100}$/.test(id)&&Array.isArray(list)&&list.every(k=>typeof k==='string'&&validCombo(k,'hold')))base.keys[id]=[...new Set(list.map(normalizeCombo))];
    if(base.keys['pen.fountain']){
      base.keys['tool.fountain']??=base.keys['pen.fountain'];
      delete base.keys['pen.fountain'];
    }
    delete base.keys['style.dots']; // Старое пользовательское назначение удалённого переключателя.
  }return base;
}
function merge(obj: object, src: unknown): void {
  if (!src || typeof src !== 'object') return;
  const target=obj as Record<string,unknown>,from=src as Record<string, unknown>;
  for (const key of Object.keys(target)) {
    const cur = target[key];
    const val = from[key];
    if (val === undefined || val === null) continue;
    if (Array.isArray(cur)) {
      if (Array.isArray(val) && val.length === cur.length && val.every((v) => typeof v === typeof cur[0])) target[key] = val;
    } else if (typeof cur === 'object' && cur !== null) {
      merge(cur as Record<string, unknown>, val);
    } else if (typeof val === typeof cur && (typeof val !== 'number' || Number.isFinite(val))) {
      target[key] = val;
    }
  }
}
