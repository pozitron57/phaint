// Плотная плитка целиком собирается в одном потоке. Порядок наложения, геометрия
// и координаты сглаживания те же, что при обычной отрисовке на главном потоке.
import { penOutline } from '../core/outline.ts';
import { drawObj, loopsToPath } from './draw.ts';
import type { TilePacket } from './tile-workers.ts';

let canvas: OffscreenCanvas;
self.onmessage = ({data}: MessageEvent<TilePacket>) => {
  const { matrix, size, first, last, strokes } = data;
  if (!canvas) canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  if (first) ctx.reset();
  if (Array.isArray(strokes)) {
    for (let i = 0; i < strokes.length; i++) {
      drawObj(ctx, strokes[i], matrix, matrix.e, matrix.f);
      if (i % 16 === 15) ctx.getImageData(0, 0, 1, 1);
    }
  } else {
    const {origins, points, colors} = strokes, {a,b,c,d,e,f} = matrix;
    let offset=0;
    for (let i=0; i<colors.length; i++) {
      const x=origins[3*i], y=origins[3*i+1], end=origins[3*i+2];
      ctx.setTransform(a,b,c,d,a*x+c*y+e,b*x+d*y+f);
      ctx.save();
      ctx.fillStyle=colors[i];
      ctx.fill(loopsToPath(penOutline(points.subarray(offset,end))));
      ctx.restore();
      offset=end;
      if (i % 16 === 15) ctx.getImageData(0, 0, 1, 1);
    }
  }
  if (last) {
    const bitmap = canvas.transferToImageBitmap();
    self.postMessage(bitmap, { transfer: [bitmap] });
  }
};
