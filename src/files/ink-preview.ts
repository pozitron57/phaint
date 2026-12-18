// Слева — штрихи с холста, справа — пути из SVG/PDF в той же рамке.
// Даже при максимальной ширине 24 px масштаб и центр формулы не меняются.
import { t } from '../core/language.ts';
import { objPath } from '../view/draw.ts';
import { inkOptions, type VectorOptions } from './export-options.ts';
import { inkSample, inkSampleFrame, type inkSamplePaths } from './ink-sample.ts';
import { DocumentWorker } from './worker-client.ts';

export function inkPreview(before: HTMLCanvasElement, after: HTMLCanvasElement, signal: AbortSignal) {
  const w = before.width = after.width = 680;
  const h = before.height = after.height = 368;
  const left = before.getContext('2d'), right = after.getContext('2d');
  if (!left || !right) return () => {};
  const frame = inkSampleFrame;
  const scale = Math.min(w / frame.width, h / frame.height);
  const x = w / 2 - scale * (frame.x + frame.width / 2);
  const y = h / 2 - scale * (frame.y + frame.height / 2);
  for (const stroke of inkSample) {
    left.setTransform(scale, 0, 0, scale, x + scale * stroke.ox, y + scale * stroke.oy);
    left.fillStyle = stroke.color;
    left.fill(objPath(stroke));
  }

  type Paths = ReturnType<typeof inkSamplePaths>;
  right.lineCap = right.lineJoin = 'round';
  const paint = (paths: Paths) => {
    right.resetTransform();
    right.clearRect(0, 0, w, h);
    paths.forEach(({ d, units, world, width }, i) => {
      const { ox, oy, color } = inkSample[i];
      const s = scale / units;
      right.setTransform(s, 0, 0, s, world ? x : x + scale * ox, world ? y : y + scale * oy);
      right.fillStyle = right.strokeStyle = color;
      const path = new Path2D(d);
      if (width === undefined) right.fill(path);
      else {
        right.lineWidth = width * units;
        right.stroke(path);
      }
    });
  };

  const worker = new DocumentWorker();
  signal.addEventListener('abort', () => worker.dispose(), {once: true});
  const caption = after.parentElement!.querySelector('figcaption')!;
  let latest: VectorOptions, last = '', busy = false;
  // Пока вычисляются контуры, держим в очереди только последнее положение бегунка.
  async function render(options: VectorOptions) {
    busy = true;
    after.setAttribute('aria-busy', 'true');
    try {
      const paths = await worker.run<Paths>('ink-preview', options);
      if (signal.aborted || options.inkMode !== latest.inkMode) return;
      paint(paths);
      if (after.style.visibility === 'hidden') {
        after.style.visibility = '';
        caption.textContent = t('export.after');
      }
    } catch {
      if (!signal.aborted && options === latest) {
        after.style.visibility = 'hidden';
        caption.textContent = t('export.previewUnavailable');
      }
    } finally {
      busy = false;
      if (!signal.aborted && options !== latest) void render(latest);
      else after.removeAttribute('aria-busy');
    }
  }
  return (options: VectorOptions) => {
    const ink = inkOptions(options);
    const key = ink.inkMode + '/' + ink.inkTolerance + '/' + ink.inkWidth;
    if (signal.aborted || key === last) return;
    last = key;
    latest = { quality: 'maximum', ...ink };
    if (!busy) void render(latest);
  };
}
