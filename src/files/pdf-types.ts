// Исходный PDF хранится один раз; его страницы — самостоятельные объекты холста.
import type { Mat, BBox, Pt } from '../core/geom.ts';
export interface PdfSource { data:string; name:string }
export interface PdfPageRef { index:number; transform:Mat }
export interface PdfLayer { svg:string; multiply?:boolean; z?:number }
/** Размер видимой страницы в пунктах PDF и её неподвижная рамка на холсте. */
export interface PdfPaper { width:number; height:number; area:BBox }
export interface PdfPaperExport { paper:Array<PdfPaper & {layers:PdfLayer[]}> }
export interface PdfPagePlacement { page:PdfPageRef; x:number; y:number; width:number; height:number; matrix?:Mat; z?:number; area?:BBox; clip?:readonly Pt[]; erasures?:readonly (readonly number[])[]; layers?:PdfLayer[] }
export interface PdfExportRequest {
  source:PdfSource;
  pages:PdfPagePlacement[];
  layout:'pages'|'sheet';
  bounds:{x:number;y:number;width:number;height:number};
  grid?:{step:number};
  /** Порядок пометок сохранён; каждый маркер — отдельный слой с умножением цвета. */
  layers?:PdfLayer[];
}
