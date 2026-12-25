// Один пакет рукописных штрихов. Вложенный Worker живёт только во время экспорта.
import { loopsToSvg } from './svg-path.ts';
import { inkExporter } from './ink-export.ts';
import type { InkBatch } from './ink-parallel.ts';

self.onmessage=({data}:MessageEvent<InkBatch>)=>{
  const {strokes,options,scale}=data;
  self.postMessage(strokes.map(inkExporter(options,scale,loopsToSvg)));
};
