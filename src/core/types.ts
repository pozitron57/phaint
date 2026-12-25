// Модель документа. Объекты неизменяемы: любая правка — это новый объект.
// Координаты точек локальные (относительно ox, oy), чтобы на бесконечном холсте
// не терять точность и чтобы перенос объекта не трогал массив точек.
import type { ShapeData } from './shapes.ts';
import { dashedPoints, type DashStyle } from './dash.ts';
import { includeSpline } from './outline.ts';
import type { BBox, Mat, Pt } from './geom.ts';
import type { Erasures } from './erasures.ts';
import type { PdfPageRef } from '../files/pdf-types.ts';

interface GroupMember {
  /** Постоянные группы от внешней к внутренней. Порядок z принадлежит самим объектам. */
  readonly groups?: readonly string[];
}

export interface StrokeObj extends GroupMember {
  readonly clip?: readonly Pt[];
  readonly kind: 'stroke';
  readonly id: number;
  /** Порядок наложения: больше — выше. */
  readonly z: number;
  readonly ox: number;
  readonly oy: number;
  /** Тройки x, y, w: осевая линия и полная толщина в точке (уже с учётом нажатия). */
  readonly pts: Float32Array;
  readonly color: string;
  /** Огибающая по общим касательным отпечатков. У прежних SVG поле отсутствует. */
  readonly brush?: 'round';
  /** Большая ось отпечатка перьевой ручки в локальных координатах, радианы. */
  readonly nibAngle?: number;
  /** Отношение малой оси отпечатка к большой. У пера из metadata v12 оно равно 0,22. */
  readonly nibAspect?: number;
  readonly dash?: DashStyle;
  readonly shape?: ShapeData;
  readonly marker?: boolean;
  readonly opacity?: number;
  /** Маркер масштабируется как целая полоса, включая некруглые концы после растяжения. */
  readonly matrix?: Mat;
  readonly erasures?: Erasures;
  /** Мировая рамка с запасом на толщину. */
  readonly bbox: BBox;
}

/** SVG из другого редактора или его отдельный фрагмент: сохраняем вектор, группы и эффекты. */
export interface SvgObj extends GroupMember {
  readonly multiply?: boolean;
  readonly pdfPage?: PdfPageRef;
  readonly clip?: readonly Pt[];
  readonly kind: 'svg';
  readonly matrix?: Mat;
  readonly erasures?: Erasures;
  readonly id: number;
  readonly z: number;
  readonly ox: number;
  readonly oy: number;
  readonly width: number;
  readonly height: number;
  readonly source: string;
  readonly bbox: BBox;
}

export interface ImageObj extends Omit<SvgObj, 'kind' | 'multiply'> { readonly kind: 'image' }
export type PdfPageObj = (SvgObj | ImageObj) & { readonly pdfPage:PdfPageRef };
/** Простой путь внешнего SVG; отверстия остаются внутри одного d. */
export interface VectorObj extends GroupMember {
  readonly clip?: readonly Pt[];
  readonly kind: 'vector'; readonly id: number; readonly z: number;
  readonly ox: number; readonly oy: number; readonly matrix: Mat;
  readonly d: string; readonly fill: string; readonly stroke: string; readonly strokeWidth: number;
  readonly fillRule: 'nonzero' | 'evenodd'; readonly linecap: CanvasLineCap; readonly linejoin: CanvasLineJoin;
  readonly opacity: number; readonly bounds: BBox; readonly bbox: BBox;
  readonly erasures?: Erasures;
  readonly background?: boolean;
  readonly multiply?: boolean;
  /** Контур собственной фигуры после стирания доступен обычному ластику. */
  readonly native?: boolean;
  /** Объединённое пятно одного прохода маркера. Ластик снимает его целиком. */
  readonly marker?: boolean;
}
export type Obj = StrokeObj | SvgObj | ImageObj | VectorObj;
export function isMarker(o:Obj):o is (StrokeObj|VectorObj)&{marker:true} {
  return (o.kind==='stroke'||o.kind==='vector')&&o.marker===true;
}
export function isPdfPage(o:Obj):o is PdfPageObj {return (o.kind==='image'||o.kind==='svg')&&o.pdfPage!==undefined;}
export function isLocked(o:Obj):boolean {return o.kind==='vector'&&o.background===true;}
export function usesMultiply(o:Obj):boolean {
  return o.kind==='stroke'?o.marker===true:(o.kind==='vector'||o.kind==='svg')&&o.multiply===true;
}

/** Общая рамка выделения или правки без склейки списков и промежуточных рамок на каждый объект. */
export function objectBounds(...groups: (readonly Obj[])[]): BBox | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const group of groups) for (const { bbox } of group) {
    minX = Math.min(minX, bbox.minX);
    minY = Math.min(minY, bbox.minY);
    maxX = Math.max(maxX, bbox.maxX);
    maxY = Math.max(maxY, bbox.maxY);
  }
  return minX === Infinity ? null : { minX, minY, maxX, maxY };
}

export function makeImage(id: number, z: number, ox: number, oy: number, width: number, height: number, source: string): ImageObj {
  return { ...makeSvg(id,z,ox,oy,width,height,source), kind: 'image' };
}

export function makeSvg(id: number, z: number, ox: number, oy: number, width: number, height: number, source: string): SvgObj {
  return { kind: 'svg', id, z, ox, oy, width, height, source, bbox: { minX: ox, minY: oy, maxX: ox + width, maxY: oy + height } };
}

// У центростремительного сплайна вклад каждой соседней хорды ограничен половиной
// максимального шага L, сумма весов — t(1−t) ≤ 1/4. При L ≤ 7,5 выход L/8
// и минимальная полутолщина помещаются в запас 1 px.
const SAFE_STEP = 7.5;

export function strokeBBox(ox: number, oy: number, pts: Float32Array, style?: Pick<StrokeObj,'nibAngle'|'shape'|'dash'>): BBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxW = 0;
  let sparse = false;
  for (let i = 0; i + 2 < pts.length; i += 3) {
    const x = pts[i];
    const y = pts[i + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (pts[i + 2] > maxW) maxW = pts[i + 2];
    if (!sparse && i) {
      const dx = x - pts[i - 3], dy = y - pts[i - 2];
      sparse = dx*dx + dy*dy > SAFE_STEP * SAFE_STEP;
    }
  }
  // Контур отходит от оси на половину толщины (с малым запасом); плюс пиксель на сглаживание краёв.
  const pad = maxW * 0.6 + 1;
  const box = { minX: ox + minX - pad, minY: oy + minY - pad, maxX: ox + maxX + pad, maxY: oy + maxY + pad };
  // У F ось не уплотняется, у фигур свои оси и головки, а точки пунктира не соединены.
  if (sparse && pts.length >= 9 && style?.nibAngle === undefined && !style?.shape) {
    const dash = style?.dash;
    if (!dash) includeSpline(box, ox, oy, pts);
    else if (!dash.dots && dash.length > SAFE_STEP) {
      for (const part of dashedPoints(pts, dash, true)) includeSpline(box, ox, oy, part);
    }
  }
  return box;
}

export function makeStroke(id: number, z: number, ox: number, oy: number, pts: Float32Array, color: string): StrokeObj {
  return { kind: 'stroke', id, z, ox, oy, pts, color, bbox: strokeBBox(ox, oy, pts) };
}
