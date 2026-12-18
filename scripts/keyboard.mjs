// Шпаргалки для документации. Раскладка берётся из реестра команд, рисунки — с кнопок Phaint.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { languages, setLanguage, t } from '../src/core/language.ts';
import { registerActions } from '../src/actions-list.ts';
import { Actions, normalizeCombo } from '../src/core/actions.ts';
import { blue, groups, ink, keyLabel, keycaps, margin, muted, rect, xmlText } from '../src/ui/keyboard-layout.ts';

const actions = new Actions();
registerActions({ actions });
const singles = new Map();
for (const { id,kind } of actions.list()) {
  if(kind==='modifier')continue;
  for (const key of actions.keysOf(id)) if (!key.includes('+')) singles.set(key, id);
}
const shown = new Set([...singles.values(), ...groups.flatMap(([, entries]) => entries.map(([id]) => id))]);
for (const { id } of actions.list()) {
  if (id.startsWith('tool.') && !shown.has(id)) throw new Error('В шпаргалке отсутствует ' + id);
}
function combo(id, last = false) {
  const keys = actions.keysOf(id);
  return normalizeCombo(last ? keys.at(-1) : keys[0]).split('+').map(part =>
    ({ Cmd:'⌘', Shift:'⇧', Ctrl:'⌃', Alt:'⌥' })[part] ?? keyLabel(part)).join('');
}
function render() {
  const title = t('keyboard.title');
  const parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="1302" height="752" viewBox="0 0 1302 752" role="img" aria-labelledby="title desc">',
    '<title id="title">Phaint · ' + title + '</title><desc id="desc">' + t('keyboard.description') + '</desc>',
    '<g font-family="Helvetica Neue, Helvetica, Arial, sans-serif">', rect(0, 0, 1302, 752, 18, '#f8fafc'),
    xmlText(margin, 63, 'Phaint', 34, blue, 750), xmlText(160, 63, title, 32, ink, 650),
    xmlText(1209, 62, 'macOS', 16, muted, 600)];
  parts.push(...keycaps(singles,t,104));
  parts.push(rect(margin, 481, 1225, 1, 0, '#c3cfdb'));
  groups.forEach(([heading, entries], i) => {
    const x = [margin, 481, 882][i];
    parts.push(xmlText(x, 519, t(heading), 23, ink, 650));
    entries.forEach(([id, message, variant], j) => {
      let keys = combo(id);
      if (variant?.startsWith('tool.')) keys = combo(variant) + ' → ' + keys;
      if (variant === 'heads') keys = combo(id, true) + ' / ' + combo('arrowHead.longer', true);
      const rowY = 553 + j * 33;
      parts.push(xmlText(x, rowY, keys, 20, blue, 650), xmlText(x + 94, rowY, t(message), 17, ink));
    });
  });
  parts.push('</g></svg>');
  return parts.join('\n') + '\n';
}
for (const {code} of languages) {
  setLanguage(code);
  writeFileSync(join(process.argv[2] ?? 'docs', code==='en'?'keyboard.svg':`keyboard.${code}.svg`), render());
}
