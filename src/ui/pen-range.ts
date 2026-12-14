// Одна шкала толщины с двумя ручками. Образец показывает рост нажима слева направо.
import { PEN_MIN, penLimit, penRange, penWidth, setPenRange, type PenRange, type WritingSettings } from '../core/brush.ts';
import { currentLanguage, t } from '../core/language.ts';
import { h } from './dom.ts';

type Edge = keyof PenRange;

export function widthLabel(value: number): string {
  return value.toLocaleString(currentLanguage(), {maximumFractionDigits: 2});
}

function drawSample(canvas: HTMLCanvasElement, range: PenRange, curve: number, color: string): void {
  const width = 260, height = 50, dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  const rgb = parseInt(color.slice(1), 16);
  canvas.classList.toggle('dark-paper', .2126*(rgb >> 16) + .7152*(rgb >> 8 & 255) + .0722*(rgb & 255) > 200);
  // Общий масштаб для обеих границ. Смена жёсткости не сдвигает концы образца.
  const scale = Math.max(4 / range.max, 40 / (range.max + 6));
  const radius = (p: number) => penWidth(range, curve, p) * scale / 2;
  const left = 9 + radius(0), right = width - 9 - radius(1), y = height / 2;
  const steps = Math.ceil(right - left);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(left, y, radius(0), Math.PI / 2, 1.5 * Math.PI);
  for (let i = 1; i < steps; i++) ctx.lineTo(left + (right-left)*i/steps, y - radius(i/steps));
  ctx.arc(right, y, radius(1), -Math.PI / 2, Math.PI / 2);
  for (let i = steps - 1; i > 0; i--) ctx.lineTo(left + (right-left)*i/steps, y + radius(i/steps));
  ctx.closePath();
  ctx.fill();
}

export function penRangeControl(current: () => WritingSettings, color: () => string, changed: () => void) {
  // Мелким толщинам для письма отдаём больше места, сохраняя весь диапазон широких штрихов.
  const limit = penLimit(current()), span = Math.log1p(limit - PEN_MIN);
  const position = (width: number) => Math.log1p(width - PEN_MIN) / span;
  const thickness = (x: number) => Math.round((PEN_MIN + Math.expm1(span * Math.max(0, Math.min(1, x)))) * 20) / 20;
  const title = h('span'), light = h('span'), strong = h('span');
  const fountain = 'contrast' in current();
  const sample = fountain ? null : h('canvas', {class:'pen-sample', role:'img'});
  const fill = h('div', {class:'range-fill'});
  const rail = h('div', {class:'range-rail'}, fill);
  const track = h('div', {class:'pen-range'}, rail);
  const values = h('div', {class:'range-values'});
  const el = h('div', {class:'pen-width'},
    h('div', {class:'row-label'}, title, values), track, sample,
    h('div', {class:'scale-labels'}, light, strong));

  function set(edge: Edge, value: number): void {
    const pen = current();
    const {min, max} = penRange(pen);
    const nextMin = edge === 'min' ? Math.min(value, max) : min;
    const nextMax = edge === 'max' ? Math.max(value, min) : max;
    if (min === nextMin && max === nextMax) return;
    setPenRange(pen, nextMin, nextMax);
    changed();
  }

  function handle(edge: Edge) {
    const number = h('input', {type:'text', inputmode:'decimal'});
    const input = h('input', {type:'range', step:'0.01'});
    const thumb = h('span', {class:'range-thumb'}, input);
    rail.append(thumb);
    values.append(number);
    input.addEventListener('input', () => set(edge, input.valueAsNumber));
    number.addEventListener('focus', () => number.select());
    const commit = () => {
      const text = number.value.trim().replace(',', '.');
      const value = Number(text);
      if (text && Number.isFinite(value) && value >= PEN_MIN && value <= limit &&
          number.value !== widthLabel(penRange(current())[edge])) set(edge, Math.round(value * 100) / 100);
      number.value = widthLabel(penRange(current())[edge]);
    };
    number.addEventListener('change', commit);
    number.addEventListener('keydown', e => {
      if (e.key === 'Enter') { commit(); number.blur(); }
      if (e.key === 'Escape') { number.value = widthLabel(penRange(current())[edge]); number.blur(); }
    });
    return (range: PenRange) => {
      const name = fountain ? t(edge === 'min' ? 'panel.broadLight' : 'panel.broadFirm')
        : t(edge === 'min' ? 'panel.minimumWidth' : 'panel.maximumWidth');
      input.setAttribute('aria-label', name);
      number.setAttribute('aria-label', name);
      input.min = String(edge === 'min' ? PEN_MIN : range.min);
      input.max = String(edge === 'min' ? range.max : limit);
      input.value = String(range[edge]);
      if (document.activeElement !== number) number.value = widthLabel(range[edge]);
      thumb.style.left = position(range[edge]) * 100 + '%';
    };
  }
  const low = handle('min');
  values.append('–');
  const high = handle('max');

  // Холст и ползунки отменяют стандартное действие pointerdown. Завершаем ввод
  // числа до касания, чтобы уже следующий штрих получил новую толщину.
  window.addEventListener('pointerdown', e => {
    const active = document.activeElement;
    if (active instanceof HTMLInputElement && values.contains(active) && active !== e.target) active.blur();
  }, true);

  // При совпадении ручек первый сдвиг выбирает границу. В остальном активная ручка
  // остаётся прежней до отрыва, даже если перо вышло за шкалу или за соседнюю ручку.
  let drag: {id:number; edge?:Edge; start:number; offset:number} | undefined;
  const move = (e: PointerEvent) => {
    if (!drag || drag.id !== e.pointerId) return;
    e.preventDefault();
    if (!drag.edge) {
      if (Math.abs(e.clientX - drag.start) < 1) return;
      drag.edge = e.clientX < drag.start ? 'min' : 'max';
    }
    const r = rail.getBoundingClientRect();
    if (!r.width) { drag = undefined; return; }
    set(drag.edge, thickness((e.clientX - drag.offset - r.left) / r.width));
  };
  track.addEventListener('pointerdown', e => {
    if (e.button !== 0 || drag) return;
    e.preventDefault();
    const r = rail.getBoundingClientRect(), x = e.clientX - r.left, {min, max} = penRange(current());
    const a = position(min) * r.width, b = position(max) * r.width;
    const edge = x < (a+b)/2 ? 'min' : 'max', offset = x - (edge === 'min' ? a : b);
    const hit = Math.abs(offset) <= 9;
    drag = {id:e.pointerId, edge:hit && a === b ? undefined : edge, start:e.clientX, offset:hit ? offset : 0};
    try { track.setPointerCapture(e.pointerId); } catch {}
    if (!hit) move(e);
  });
  const stop = (e: PointerEvent) => { if (drag?.id === e.pointerId) drag = undefined; };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', stop);
  window.addEventListener('pointercancel', stop);
  track.addEventListener('lostpointercapture', stop);
  window.addEventListener('blur', () => { drag = undefined; });

  let lastSample = '';
  function sync(): void {
    const pen = current(), range = penRange(pen);
    title.textContent = t(fountain ? 'panel.broadStroke' : 'panel.widthRange');
    light.textContent = t('panel.lightPressure');
    strong.textContent = t('panel.strongPressure');
    low(range);
    high(range);
    fill.style.left = position(range.min) * 100 + '%';
    fill.style.right = (1 - position(range.max)) * 100 + '%';
    if (!sample) return;
    sample.setAttribute('aria-label', t('panel.pressureSample'));
    const ink = color(), key = [range.min, range.max, pen.curve, ink, window.devicePixelRatio].join('/');
    if (key !== lastSample) {
      drawSample(sample, range, pen.curve, ink);
      lastSample = key;
    }
  }
  return {el, sync};
}
