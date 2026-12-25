// Общая геометрия клавиш, короткие подписи и легенда для статической и персональной шпаргалок.
import type { LabelKey } from '../core/language.ts';
import { QUICK_COLORS } from '../core/settings.ts';
import { ICONS } from './dom.ts';

const captions:Record<string,[LabelKey,string?]> = {
  'tool.pen': ['action.tool.pen', 'pen'], 'tool.line': ['action.tool.line', 'line'],
  'tool.arrow': ['action.tool.arrow', 'arrow'], 'tool.coordinates': ['keyboard.tool.coordinates', 'coordinates'],
  'tool.ellipse': ['keyboard.tool.ellipse', 'ellipse'], 'tool.sine': ['keyboard.tool.sine', 'sine'],
  'tool.rectangle': ['keyboard.tool.rectangle', 'rectangle'],
  'tool.parabola': ['action.tool.parabola', 'parabola'], 'tool.hyperbola': ['action.tool.hyperbola', 'hyperbola'],
  'tool.marker': ['keyboard.tool.marker', 'marker'], 'tool.select': ['keyboard.tool.select', 'select'],
  'tool.fountain': ['keyboard.tool.fountain', 'fountain'],
  'style.solid': ['panel.solid', 'solid'], 'style.dashed': ['keyboard.style.dashed', 'dash'],
  'style.dotted': ['keyboard.style.dotted', 'dots'],
  'style.perTool': ['keyboard.style.perTool'],
  'color.blue': ['action.color.blue', 'color'], 'color.red': ['action.color.red', 'color'], 'color.green': ['action.color.green', 'color'],
  'color.palette': ['keyboard.color.palette'], 'edit.undo': ['keyboard.edit.undo', 'undo'], 'edit.redo': ['keyboard.edit.redo', 'redo'],
  'edit.pasteImage': ['keyboard.edit.pasteImage', 'image'], 'edit.delete': ['keyboard.edit.delete'],
  'ui.brush': ['keyboard.ui.brush', 'sliders'], 'ui.toolbar': ['keyboard.ui.toolbar'], 'ui.escape': ['settings.cancel'],
  'ui.debug': ['help.debug'], 'view.fullscreen': ['keyboard.view.fullscreen'],
  'view.grid': ['keyboard.view.grid', 'grid'], 'view.reset': ['keyboard.view.reset'],
  'view.zoomIn': ['keyboard.view.zoomIn'], 'view.zoomOut': ['keyboard.view.zoomOut'],
  'view.left': ['keyboard.view.left'], 'view.right': ['keyboard.view.left'],
  'view.up': ['keyboard.view.left'], 'view.down': ['keyboard.view.left'],
  'width.thinner': ['keyboard.width.thinner'], 'width.thicker': ['keyboard.width.thicker'],
  'selection.rotate.BracketLeft': ['keyboard.selection.rotate.BracketLeft'], 'selection.rotate.BracketRight': ['keyboard.selection.rotate.BracketRight'],
  'selection.rotate.Comma': ['keyboard.selection.rotate.Comma'], 'selection.rotate.Period': ['keyboard.selection.rotate.Period'],
  'tool.arrowBoth': ['keyboard.tool.arrowBoth', 'arrowBoth'],
  'tool.selectBox': ['keyboard.tool.selectBox', 'select'],
  'tool.space': ['keyboard.tool.space', 'space'],
  'edit.pasteImageFree': ['keyboard.edit.pasteImageFree', 'image'],
  'selection.flipArrowHead': ['keyboard.selection.flipArrowHead'],
  'selection.order.front': ['keyboard.selection.order.front'],
  'selection.order.back': ['keyboard.selection.order.back'],
  'selection.order.forward': ['keyboard.selection.order.forward'],
  'selection.order.backward': ['keyboard.selection.order.backward'],
  'style.previous': ['keyboard.style.previous'],
  'arrowHead.narrower': ['keyboard.arrowHead.narrower'],
  'arrowHead.wider': ['keyboard.arrowHead.wider'],
  'arrowHead.shorter': ['keyboard.arrowHead.shorter'],
  'arrowHead.longer': ['keyboard.arrowHead.longer'],
  'edit.copyImageText': ['keyboard.edit.copyImageText'],
  'edit.selectAll': ['keyboard.edit.selectAll'],
  'selection.group': ['keyboard.selection.group'],
  'selection.ungroup': ['keyboard.selection.ungroup'],
  'file.new': ['keyboard.file.new'],
  'file.recent': ['keyboard.file.recent'],
  'file.saveAs': ['keyboard.file.saveAs'],
  'app.close': ['keyboard.app.close'],
  'app.nextWindow': ['keyboard.app.nextWindow'],
  'app.previousWindow': ['keyboard.app.previousWindow'],
  'app.quit': ['keyboard.app.quit'],
  'app.hide': ['keyboard.app.hide'],
  'app.hideOthers': ['keyboard.app.hideOthers'],
  'selection.rotate.Shift+Comma': ['keyboard.selection.rotate.ShiftComma'],
  'selection.rotate.Shift+Period': ['keyboard.selection.rotate.ShiftPeriod'],
  'view.rotateCw': ['keyboard.view.rotateCw'],
  'view.rotateCcw': ['keyboard.view.rotateCcw'],
  'tool.adiabat': ['action.tool.adiabat', 'hyperbola'], 'tool.eraser': ['action.tool.eraser', 'eraser'],
  'file.open': ['file.open', 'open'], 'file.save': ['action.file.save', 'save'], 'file.export': ['export.export'],
  'ui.shortcuts': ['panel.settings', 'keyboard'], 'ui.background': ['keyboard.view.grid', 'grid'],
  'color.menu': ['action.color.menu', 'color'], 'edit.copy': ['menu.copy'], 'edit.cut': ['menu.cut'],
  'edit.paste': ['menu.paste'], 'app.minimize': ['menu.minimize'], 'app.newWindow': ['menu.newWindow'],
  'gesture.pan': ['keyboard.gesture.pan'],
};
const letters = (word:string) => [...word].map(letter => 'Key' + letter);
const rows:(string|[string,number])[][] = [
  [['Escape', 1.5], ...Array.from({length:12}, (_, i) => 'F' + (i + 1)), ['Power', 1.5]],
  ['Backquote', ...[...'1234567890'].map(digit => 'Digit' + digit), 'Minus', 'Equal', ['Backspace', 2]],
  [['Tab', 1.5], ...letters('QWERTYUIOP'), 'BracketLeft', 'BracketRight', ['Backslash', 1.5]],
  [['CapsLock', 1.75], ...letters('ASDFGHJKL'), 'Semicolon', 'Quote', ['Enter', 2.25]],
  [['Shift', 2.25], ...letters('ZXCVBNM'), 'Comma', 'Period', 'Slash', ['Shift', 2.75]],
  ['Fn', 'Ctrl', ['Alt', 1.25], ['Cmd', 1.25], ['Space', 5.25], ['Cmd', 1.25], 'Alt', 'ArrowLeft', 'Arrows', 'ArrowRight'],
];
const symbols:Record<string,string> = {
  Escape:'esc', Backquote:'`', Minus:'−', Equal:'=', Backspace:'delete', Tab:'tab', BracketLeft:'[', BracketRight:']',
  Backslash:'\\', CapsLock:'caps lock', Semicolon:';', Quote:"'", Enter:'return', Shift:'⇧ shift', Comma:',', Period:'.',
  Slash:'/', Fn:'fn', Ctrl:'⌃ control', Alt:'⌥ option', Cmd:'⌘ command', Space:'space', Power:'◉',
  ArrowLeft:'←', ArrowRight:'→', ArrowUp:'↑', ArrowDown:'↓',
};
export const groups:[LabelKey,[string,LabelKey,string?][]][] = [
  ['keyboard.group.shapes', [
    ['tool.arrowBoth', 'keyboard.legend.tool.arrowBoth'],
    ['tool.adiabat', 'keyboard.legend.tool.adiabat'],
    ['gesture.ellipse', 'keyboard.legend.gesture.ellipse', 'tool.ellipse'],
    ['gesture.square', 'keyboard.legend.gesture.square', 'tool.rectangle'],
    ['gesture.bezier', 'keyboard.legend.gesture.bezier'],
    ['arrowHead.shorter', 'keyboard.legend.arrowHead.shorter', 'heads'],
  ]],
  ['help.canvas', [
    ['tool.eraser', 'action.tool.eraser'], ['ui.background', 'keyboard.legend.ui.background'],
    ['gesture.grid', 'action.gesture.grid'],
    ['tool.selectBox', 'keyboard.legend.tool.selectBox'],
    ['gesture.selectionBox', 'keyboard.legend.gesture.selectionBox'],
    ['tool.space', 'keyboard.legend.tool.space'],
  ]],
  ['keyboard.group.files', [
    ['file.open', 'keyboard.legend.file.open'],
    ['file.save', 'keyboard.legend.file.save'], ['file.saveAs', 'action.file.saveAs'],
    ['file.export', 'export.export'], ['edit.copyImageText', 'keyboard.legend.edit.copyImageText'],
    ['ui.shortcuts', 'keyboard.legend.ui.shortcuts'],
  ]],
];
export const keyLabel = (key:string) => symbols[key] ?? key.replace(/^(Key|Digit)/, '');
const esc = (text:string) => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
export const xmlText = (x:number, y:number, value:string, size:number, fill:string, weight = 500, fit?:number) =>
  '<text x="' + x + '" y="' + y + '" font-size="' + size + '" fill="' + fill + '" font-weight="' + weight + '"' +
    (fit?' textLength="'+fit+'" lengthAdjust="spacingAndGlyphs"':'') + '>' + esc(value) + '</text>';
export const rect = (x:number, y:number, w:number, h:number, radius:number, fill:string, stroke = 'none') =>
  '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + radius + '" fill="' + fill + '" stroke="' + stroke + '"/>';
export const ink = '#192e48', blue = '#315ca8', muted = '#526576';
const pitch = 82;
export const margin = 36;

export function keycaps(singles:Map<string,string>, t:(key:LabelKey)=>string, top:number, titles?:Map<string,string>, mods:string[]=[]):string[] {
  const parts:string[]=[];
  function keycap(code:string, x:number, y:number, w:number, h:number) {
    const id = singles.get(code), caption = id && captions[id], tool = id?.startsWith('tool.');
    const active = !!id, accent = id?.startsWith('color.') ? QUICK_COLORS[id.slice(6) as keyof typeof QUICK_COLORS] : undefined;
    const fill = mods.includes(code) ? '#cce0ff' : tool ? '#e6efff' : active ? '#ffffff' : '#eff2f5';
    parts.push(rect(x, y, w, h, 7, fill, tool ? '#a6bddf' : '#ccd5dd'));
    const label = keyLabel(code);
    const keyInk = active ? ink : '#6b7988';
    const short = h < 40;
    parts.push(xmlText(x + 9, y + (short ? 17 : 24), label, label.length > 3 ? 14 : short ? 15 : 20, keyInk, 650));
    if (!id) return;
    if (!caption && !titles) throw new Error('В шпаргалке отсутствует подпись для ' + id);
    if (caption && caption[1] && (!titles || (h >= 51 && (label.length < 4 || w >= pitch)))) {
      parts.push('<g transform="translate(' + (x+w-32) + ' ' + (y+5) + ')" fill="none" color="' + (accent ?? blue) +
        '" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + ICONS[caption[1]] + '</g>');
    }
    const text=caption ? t(caption[0]) : titles?.get(id) ?? '';
    // На переназначенной клавише может оказаться длинное название команды.
    // В легенде оно всегда доступно целиком. У коротких стрелок остаётся одна строка.
    const compact=h<30;
    if(compact && (!titles||id==='view.up'||id==='view.down'))return;
    const labelText=short?text.replace('\n',' '):text;
    const textSize = short ? 11.5 : w < pitch && labelText.length > 7 ? 12 : 13;
    const lines = labelText.split('\n');
    const space=w-(compact?34:16);
    for(const [i,line] of lines.entries()){
      const max=Math.floor(space/5.3);
      const value=titles&&line.length>max?line.slice(0,max-1)+'…':line;
      const fit=titles&&value.length*7>space ? space : undefined;
      parts.push(xmlText(x+(compact?28:9),y+h-8-(lines.length-1-i)*13,value,textSize,tool?'#234678':muted,500,fit));
    }
  }
  let y = top;
  for (const [index, row] of rows.entries()) {
    const h = index === 0 ? 39 : index === 5 ? 51 : 56;
    let x = margin;
    for (const key of row) {
      const [code, units] = Array.isArray(key) ? key : [key, 1];
      const w = pitch * units - 5;
      if (code === 'Arrows') {
        keycap('ArrowUp', x, y, w, 23);
        keycap('ArrowDown', x, y+27, w, 24);
      } else keycap(code, x, y, w, h);
      x += pitch * units;
    }
    y += h + 6;
  }
  return parts;
}
