// Образец письма в панели пера проходит тот же путь от касаний до чернильного контура, что и холст.
import { inkDash } from '../core/shapes.ts';
import { bboxUnion } from '../core/geom.ts';
import type { FountainSettings } from '../core/brush.ts';
import type { InkSettings } from '../core/settings.ts';
import { StrokeBuilder } from '../core/stroke-builder.ts';
import { makeStroke } from '../core/types.ts';
import { objPath } from '../view/draw.ts';

const pageWidth = 256, pageHeight = 66;
const identity = (x: number, y: number) => ({x, y});
// Одна связка с петлёй, затем два отдельных касания для цифр.
const axes = [
  'M0 32 C12 32 26 18 32 6 C39 -7 28 -4 19 13 C12 27 9 35 17 34 '
    + 'C24 34 39 15 43 12 C46 10 39 25 37 30 C32 44 49 31 62 12 '
    + 'C64 10 56 26 55 31 C53 40 68 31 79 21 C95 8 90 6 84 9 '
    + 'C72 16 66 31 74 34 C81 37 90 29 99 25',
  'M109 15 C111 5 124 0 128 5 C134 13 117 24 110 31 Q107 35 112 34 Q122 32 130 34',
  'M140 8 C150 1 165 0 156 12 Q152 17 141 21 C155 15 163 19 157 27 C152 35 142 37 135 33',
];
let traces: DOMPoint[][] | undefined;

function sampleTrace(d: string): DOMPoint[] {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  const length = path.getTotalLength(), steps = Math.ceil(length);
  return Array.from({length: steps + 1}, (_, i) => path.getPointAtLength(i * length / steps));
}

export function drawFountainSample(canvas: HTMLCanvasElement, nib: FountainSettings, ink: InkSettings): void {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(pageWidth * dpr);
  canvas.height = Math.round(pageHeight * dpr);
  const ctx = canvas.getContext('2d')!;
  traces ??= axes.map(sampleTrace);
  const strokes = traces.map(trace => {
    const b = new StrokeBuilder(nib, identity, 1, trace[0].x, trace[0].y);
    for (const [i, p] of trace.entries()) {
      const pressure = .5 + .24 * Math.sin(i / trace.length * Math.PI * 3);
      b.add(p.x, p.y, pressure, i * 5);
    }
    return {...makeStroke(0, 0, b.ox, b.oy, b.finish()!, ink.color), ...b.brush, dash: inkDash(ink, ink.width)};
  });
  const box = strokes.map(stroke => stroke.bbox).reduce(bboxUnion);
  const scale = Math.min((pageWidth - 24)/(box.maxX - box.minX), (pageHeight - 14)/(box.maxY - box.minY));
  const left = (pageWidth - scale*(box.minX + box.maxX))/2;
  const top = (pageHeight - scale*(box.minY + box.maxY))/2;
  const rgb = parseInt(ink.color.slice(1), 16);
  const lightInk = .2126*(rgb >> 16) + .7152*(rgb >> 8 & 255) + .0722*(rgb & 255) > 200;
  canvas.classList.toggle('dark-paper', lightInk);
  ctx.scale(dpr, dpr);
  ctx.fillStyle = lightInk ? '#738095' : '#dce3ed';
  ctx.fillRect(0, top + scale*34, pageWidth, 1/dpr);
  ctx.fillStyle = ink.color;
  for (const stroke of strokes) {
    ctx.setTransform(scale*dpr, 0, 0, scale*dpr, (left + scale*stroke.ox)*dpr, (top + scale*stroke.oy)*dpr);
    ctx.fill(objPath(stroke));
  }
}
