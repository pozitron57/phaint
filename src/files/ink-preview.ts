// Образец ЭДС для окна экспорта. Слева — тот же контур, что на холсте,
// справа — путь из SVG/PDF с учётом масштаба записи и выбранной толщины.
import { makeStroke, type StrokeObj } from '../core/types.ts';
import { objPath } from '../view/draw.ts';
import { fromBase64 } from './binary.ts';
import { loopsToSvg } from './codec.ts';
import { inkOptions, type VectorOptions } from './export-options.ts';
import { inkExporter } from './ink-export.ts';

// Исходные x, y, ширина из metadata v11 рукописной буквы, 48 отсчётов.
const points = new Float32Array(fromBase64(
  'AAAAAAAAAAAR87M/ANcdPojckz7FrM8/l1CIP9RpPD/qNRBAjRnKP0vJXj+jPx1AQWtsQDS1kD/faStAVcDmQMmYoj8L5C9A'+
  '6FoUQfhhkD+apjBADGlAQdExMD87Sy5AXQ5hQaOoUT687CVAALSHQdRdIL8aVBtAgpquQRzWHcCpOwFAaazKQfFdi8DkDdg/'+
  'EVvbQe9/wcC9rMg/HR3fQYjr3MCcBs4/QZHfQeMu6MD9Gtc/4cXdQR7d8MAtdeA/NobZQREt+MBcEus/h5/FQUrnAcHYOABA'+
  'f6W3QadBAMHluwRAfducQRjy5sChfg5A9l+DQXkMvMAaYBlAo+lxQeekosAJEB5AGO1aQTJaacBO1CRASRBQQYRu/r85KylA'+
  'fnhOQWA6mL+YkCpAVcNRQY4Eob757itAnCFaQSysKD94nyxArEl1QfIvF0CheCxAajyEQW9oS0CROypA1gaZQd08kECVLB9A'+
  'weSrQV8NrUDqvxRA79StQaPpvkB3pxJA+DKoQYFUz0Ak+hJA8gSfQZCK3kCLBhVADENiQfDQEUGYVjFADbZJQclHIkEbYD5A'+
  'NPY9Qdl7M0GAdEhAiok7QUXgO0GZh05AV5w9Qc8RQkGseVJA0WtIQRPqTEEqU1VAKjRcQf4fV0ERn1dAQ+J3QSRCXkFtx1hA'+
  'LiiOQVL7YkE2XFlAUZS5QUcNZ0F07lhAYyrQQYe0Y0HVeE5AklvkQbLUXEEsNjdA5+X6QQFEUUEsPxJAAEgPQgDAN0HmxMc/'
).buffer);
const letter: StrokeObj = { ...makeStroke(429, 0, 361.8203125, 846.9427773341049, points, '#315ca8'), brush:'round' };

export function inkPreview(before: HTMLCanvasElement, after: HTMLCanvasElement): (options: VectorOptions) => void {
  const w = before.width = after.width = 680;
  const h = before.height = after.height = 368;
  const left = before.getContext('2d'), right = after.getContext('2d');
  if (!left || !right) return () => {};
  const {minX, minY, maxX, maxY} = letter.bbox;
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  left.fillStyle = right.fillStyle = right.strokeStyle = letter.color;
  right.lineCap = right.lineJoin = 'round';
  let last = '', previousScale = 0;
  return options => {
    const ink = inkOptions(options);
    const key = ink.inkMode + '/' + ink.inkTolerance + '/' + ink.inkWidth;
    if (key === last) return;
    last = key;
    const {d, units, world, width} = inkExporter(ink, 1, loopsToSvg)(letter);
    // Общий масштаб, вплоть до ширины 24 px. При смене допуска рамка неподвижна.
    const extra = Math.max(0, (width ?? 0) - 4);
    const scale = h / (maxY - minY + 2 + extra);
    const x = w / 2 - scale * (cx - letter.ox), y = h / 2 - scale * (cy - letter.oy);
    if (scale !== previousScale) {
      previousScale = scale;
      left.resetTransform();
      left.clearRect(0, 0, w, h);
      left.setTransform(scale, 0, 0, scale, x, y);
      left.fill(objPath(letter));
    }
    right.resetTransform();
    right.clearRect(0, 0, w, h);
    right.setTransform(scale, 0, 0, scale, x, y);
    if (world) right.translate(-letter.ox, -letter.oy);
    right.scale(1 / units, 1 / units);
    const path = new Path2D(d);
    if (width === undefined) right.fill(path);
    else {
      right.lineWidth = width * units;
      right.stroke(path);
    }
  };
}
