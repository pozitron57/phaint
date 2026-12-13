// Браузерная сборка SVGO 3 поставляется без отдельного объявления модуля.
declare module 'svgo/dist/svgo.browser.js' {
  export { optimize } from 'svgo';
}
declare module 'svgo/lib/path.js' {
  export function parsePathData(d:string):import('svgo/lib/types').PathDataItem[];
}
