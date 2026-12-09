// Образец письма в панели пера проходит тот же путь от касаний до чернильного контура, что и холст.
import { inkDash } from '../core/shapes.ts';
import { bboxUnion } from '../core/geom.ts';
import { penRange, penWidth, thinRatio, type FountainSettings } from '../core/brush.ts';
import { t } from '../core/language.ts';
import type { InkSettings } from '../core/settings.ts';
import { StrokeBuilder } from '../core/stroke-builder.ts';
import { makeStroke } from '../core/types.ts';
import { objPath } from '../view/draw.ts';
import { h } from './dom.ts';

const pageWidth = 184, pageHeight = 54;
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

function handwriting(nib: FountainSettings, ink: InkSettings, pressure: number) {
  traces ??= axes.map(sampleTrace);
  return traces.map(trace => {
    const b = new StrokeBuilder(nib, identity, 1, trace[0].x, trace[0].y);
    for (const [i, p] of trace.entries()) b.add(p.x, p.y, pressure, i * 5);
    return {...makeStroke(0, 0, b.ox, b.oy, b.finish()!, ink.color), ...b.brush, dash: inkDash(ink, ink.width)};
  });
}

export function fountainSamples(nib: FountainSettings, currentInk: () => InkSettings) {
  const el = h('div', {class:'nib-samples', role:'group'});
  const rows = (['panel.lightPressure', 'panel.mediumPressure', 'panel.strongPressure'] as const).map(key => {
    const label = h('span'), canvas = h('canvas', {class:'nib-sample', role:'img'});
    el.append(h('div', {class:'nib-example'}, label, canvas));
    return {key, label, canvas};
  });
  let lastSample = '';
  function sync(): void {
    el.setAttribute('aria-label', t('panel.handwritingSample'));
    for (const {key, label, canvas} of rows) {
      label.textContent = t(key);
      canvas.setAttribute('aria-label', t(key));
    }
    const ink = currentInk(), dpr = window.devicePixelRatio || 1;
    const key = JSON.stringify([nib, ink, dpr]);
    if (key === lastSample) return;
    lastSample = key;
    // У трёх строк одна ось и один масштаб. За пределами обычных толщин
    // подбираем размер букв так, чтобы различались и петли, и тонкие штрихи.
    const range = penRange(nib), {max} = range;
    const visibleWidth = max < 2 ? 1 + max/2 : max > 12 ? 12 + 2*Math.log(max/12) : max;
    const zoom = visibleWidth / max;
    const sampleNib = {...nib, width:nib.width*zoom}, sampleInk = {...ink, width:ink.width*zoom};
    const pressures = [0, .5, 1];
    const lines = pressures.map(p => handwriting(sampleNib, sampleInk, p));
    // Средняя строка не участвует в подгонке. Жёсткость меняет только её.
    const box = [...lines[0], ...lines[2]].map(stroke => stroke.bbox).reduce(bboxUnion);
    const scale = Math.min((pageWidth - 12)/(box.maxX - box.minX), (pageHeight - 6)/(box.maxY - box.minY));
    const left = (pageWidth - scale*(box.minX + box.maxX))/2;
    const top = (pageHeight - scale*(box.minY + box.maxY))/2;
    const rgb = parseInt(ink.color.slice(1), 16);
    const light = .2126*(rgb >> 16) + .7152*(rgb >> 8 & 255) + .0722*(rgb & 255) > 200;
    rows.forEach(({canvas}, i) => {
      canvas.width = Math.round(pageWidth * dpr);
      canvas.height = Math.round(pageHeight * dpr);
      canvas.classList.toggle('dark-paper', light);
      const ctx = canvas.getContext('2d')!;
      ctx.scale(dpr, dpr);
      ctx.fillStyle = light ? '#738095' : '#dce3ed';
      ctx.fillRect(0, top + scale*34, pageWidth, 1/dpr);
      ctx.fillStyle = ink.color;
      // Волосные линии могут оказаться уже пикселя. Обводка только в образце
      // сохраняет связки видимыми даже при предельно большом размахе толщин.
      const fine = penWidth(range, nib.curve, pressures[i]) * zoom * thinRatio(nib);
      const extra = .35 / scale - fine;
      if (extra > 0) {
        ctx.strokeStyle = ink.color;
        ctx.lineWidth = extra;
        ctx.lineJoin = 'round';
      }
      for (const stroke of lines[i]) {
        ctx.setTransform(scale*dpr, 0, 0, scale*dpr, (left + scale*stroke.ox)*dpr, (top + scale*stroke.oy)*dpr);
        const path = objPath(stroke);
        ctx.fill(path);
        if (extra > 0) ctx.stroke(path);
      }
    });
  }
  return {el, sync};
}

/** Угол от вертикали в экранных координатах, как у оси раскрытия FountainNib. */
export function nibDirection(nib: FountainSettings) {
  const el = h('span', {class:'nib-direction', role:'img'});
  el.innerHTML = `<svg viewBox="0 0 74 52" aria-hidden="true">
    <path d="M37 7L8 36A41 41 0 0 0 66 36Z" fill="currentColor" opacity=".08"/>
    <g fill="none" stroke="currentColor" opacity=".55">
      <path d="M8 36A41 41 0 0 0 66 36M11 33L8 36M63 33L66 36"/>
      <path d="M37 7V48" stroke-dasharray="3 3"/>
    </g>
    <g fill="currentColor">
      <circle cx="37" cy="7" r="3.5"/>
      <path d="M35 7h4v26h5l-7 11-7-11h5z"/>
    </g>
  </svg>`;
  const arrow = el.querySelector('g:last-child')!;
  function sync(): void {
    el.title = t('panel.broadDirection');
    el.setAttribute('aria-label', el.title);
    arrow.setAttribute('transform', `rotate(${nib.slant} 37 7)`);
  }
  return {el, sync};
}
