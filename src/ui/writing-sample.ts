// Три одинаковые надписи при слабом, среднем и сильном нажиме ручки D или пера F.
import { inkDash, withShapeBounds } from '../core/shapes.ts';
import { bboxUnion } from '../core/geom.ts';
import { penRange, penWidth, thinRatio, type WritingSettings } from '../core/brush.ts';
import { t } from '../core/language.ts';
import type { InkSettings } from '../core/settings.ts';
import { StrokeBuilder } from '../core/stroke-builder.ts';
import { objPath } from '../view/draw.ts';
import { h } from './dom.ts';
import { penTraces } from './pen-sample-data.ts';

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
type Trace = [number, number][];

function sampleTrace(d: string): Trace {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  const length = path.getTotalLength(), steps = Math.ceil(length);
  return Array.from({length: steps + 1}, (_, i) => {
    const {x, y} = path.getPointAtLength(i * length / steps);
    return [x, y];
  });
}

function handwriting(traces: Trace[], brush: WritingSettings, ink: InkSettings, pressure: number) {
  return traces.map(trace => {
    const b = new StrokeBuilder(brush, identity, 1, ...trace[0]);
    for (const [i, [x, y]] of trace.entries()) b.add(x, y, pressure, i * 5);
    return withShapeBounds({kind:'stroke', id:0, z:0, ox:b.ox, oy:b.oy, pts:b.finish()!, color:ink.color, ...b.brush, dash:inkDash(ink, ink.width)});
  });
}

export function writingSamples(current: () => WritingSettings, currentInk: () => InkSettings) {
  const fountain = 'contrast' in current();
  let traces: Trace[] | undefined;
  const el = h('div', {class:'writing-samples', role:'group'});
  const rows = (['panel.lightPressure', 'panel.mediumPressure', 'panel.strongPressure'] as const).map(key => {
    const label = h('span'), canvas = h('canvas', {class:fountain ? 'nib-sample' : 'pen-sample', role:'img'});
    el.append(h('div', {class:'writing-example'}, label, canvas));
    return {key, label, canvas};
  });
  let lastSample = '';
  function sync(): void {
    el.setAttribute('aria-label', t('panel.handwritingSample'));
    for (const {key, label, canvas} of rows) {
      label.textContent = t(key);
      canvas.setAttribute('aria-label', t(key));
    }
    const settings = current(), ink = currentInk(), dpr = window.devicePixelRatio || 1;
    // В SVG уже сохранена сглаженная ось D. Меняем только ширину по нажиму.
    const brush = 'contrast' in settings ? settings : {...settings, smoothing:0, speed:0, taper:0};
    const key = JSON.stringify([brush, ink, dpr]);
    if (key === lastSample) return;
    lastSample = key;
    // Для D расстояние между линиями знака равенства чуть больше 6.
    // Сохраняем просвет и при самой широкой ручке. У F оставляем место для петель.
    const range = penRange(brush), {max} = range;
    const visibleWidth = max < 2 ? 1 + max/2 : !fountain ? 6*max/(max+4)
      : max > 12 ? 12 + 2*Math.log(max/12) : max;
    const zoom = visibleWidth / max;
    const sampleBrush = {...brush, width:brush.width*zoom}, sampleInk = {...ink, width:ink.width*zoom};
    const pressures = [0, .5, 1];
    const paths = traces ??= fountain ? axes.map(sampleTrace) : penTraces;
    const lines = pressures.map(p => handwriting(paths, sampleBrush, sampleInk, p));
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
      ctx.fillRect(0, top + scale*(fountain ? 34 : 59), pageWidth, 1/dpr);
      ctx.fillStyle = ink.color;
      // Волосные линии могут оказаться уже пикселя. Обводка только в образце
      // сохраняет связки видимыми даже при предельно большом размахе толщин.
      const fine = penWidth(range, brush.curve, pressures[i]) * zoom * ('contrast' in brush ? thinRatio(brush) : 1);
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
