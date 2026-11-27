// Версии выходного SVG. В SVG 2 у корневого svg нет атрибута version, ссылки записываются без XLink.
export const SVG_VERSIONS = ['1.1', '2.0'] as const;
export type SvgVersion = typeof SVG_VERSIONS[number];
export const DEFAULT_SVG_VERSION:SvgVersion = '1.1';
export const isSvgVersion = (value:unknown):value is SvgVersion => value === '1.1' || value === '2.0';
export const SVG11_VERSION = ' version="1.1"';
export const XLINK_NAMESPACE = ' xmlns:xlink="http://www.w3.org/1999/xlink"';

/** Только векторные страницы, построенные MuPDF. При повторном сохранении страница
 * может прийти из рабочего SVG другой версии. Она должна остаться самостоятельным SVG. */
export function pdfPageSvgVersion(source:string, version:SvgVersion):string {
  if (version === '2.0') {
    return source.replace(/<svg\b[^>]*>/, root => root.replace(SVG11_VERSION, '').replace(XLINK_NAMESPACE, ''))
      .replaceAll(' xlink:href="', ' href="');
  }
  const page = source.replaceAll(' href="', ' xlink:href="');
  return page.replace(/<svg\b[^>]*>/, root => {
    const versionAttr = root.includes(SVG11_VERSION) ? '' : SVG11_VERSION;
    const namespace = !root.includes(XLINK_NAMESPACE) && page.includes(' xlink:href="') ? XLINK_NAMESPACE : '';
    return root.slice(0, -1) + namespace + versionAttr + '>';
  });
}
