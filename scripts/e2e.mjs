// Последовательная проверка Electron. Каждый обычный сценарий использует отдельные временные данные.
// Три последних запуска проверяют восстановление после сбоя и штатное закрытие настоящего процесса.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import electron from 'electron';
import {verifyScreenshotPdf,verifyVectorPdf} from '../test/verify-vector-pdf.mjs';

const data = mkdtempSync(join(tmpdir(), 'phaint-lifecycle-'));
const languageData=mkdtempSync(join(tmpdir(),'phaint-language-'));
const recentData=mkdtempSync(join(tmpdir(),'phaint-recent-'));
const windowsData=mkdtempSync(join(tmpdir(),'phaint-windows-'));
const run = (name, extra = [], close = false, entry = '.') => {
  const result = spawnSync(electron, [entry, `--run=test/e2e/${name}.js`, `--shot=dist/e2e/${name}.png`, ...extra], { encoding:'utf8', timeout:120000 });
  process.stdout.write(result.stdout ?? '');
  if (result.status !== 0 || (!close && !result.stdout?.includes('"ok":true'))) {
    process.stderr.write(result.stderr ?? '');
    throw result.error ?? new Error(`Сценарий ${name} завершился с кодом ${result.status}`);
  }
  const row=result.stdout?.split('\n').find(line=>line.startsWith('RESULT '));return row?JSON.parse(row.slice(7)).result:undefined;
};
try {
  run('language',[`--test-data=${languageData}`,'--choose-language=en']);
  run('language',[`--test-data=${languageData}`]);
  run('start-fullscreen',['--size=520x650']);
  run('color-cycle',['--size=520x650']);
  run('stationary-cursor', [], false, 'test/offscreen-cursor.cjs');
  run('marker-first');run('marker-file');run('phaint');await verifyVectorPdf(run('ink-export').path,2);
  run('export-preview');run('export-estimate');
  await verifyScreenshotPdf(run('screenshot-export',['--size=520x650']));
  run('pv');run('rectangle');run('rectangle-snap');run('ellipse');run('cell-snap');run('snap-pause');
  run('eraser-redraw'); run('vector-eraser'); run('dense-tiles');
  run('long-stroke'); run('long-stroke-export');
  run('export-ink');
  run('width'); run('pen-range');
  run('fountain-pen'); run('fountain-range',['--size=520x650']); run('fountain-digits');
  run('pen'); run('pen-taps'); run('pen-pressure'); run('files'); run('file-cancel'); run('input'); run('stroke-lifecycle'); run('tools'); run('line'); run('ink-styles'); run('media'); run('features'); run('sine'); run('editing'); run('refinements'); run('polish'); run('geometry-tools'); run('bezier'); run('coordinates'); run('adiabat'); run('grid-crop');
  run('clipboard-export'); run('image-snap'); run('image-text'); run('windows'); run('windows-files'); run('windows-external'); run('export-quality'); run('shortcuts'); run('shortcut-gestures'); run('shortcut-layout',['--size=520x650']);
  run('modifier-scheme');for(const path of run('pdf-grid').paths)await verifyVectorPdf(path);await verifyVectorPdf(run('pdf-eraser').path);await verifyVectorPdf(run('contour-curves',['--size=520x650']).path);run('raster-options');run('svg-minify');
  run('ui-files');run('tool-hints-grid');run('selection-keys');run('selection-hit');run('selection-nearest');run('selection-resize');run('selection-snap');run('selection-order');run('space');run('svg-parts');run('svg-opening');run('pdf-import');run('arrow-modes');run('line-arrows');run('endpoint-snap');run('bezier-redraw');run('bezier-selection');run('bezier-remove');run('shape-redraw');
  run('svg-grid');run('svg-background');run('svg-presentation');run('svg-edit');run('transform-preview');run('bulk-transform');
  run('recent-write',[`--test-data=${recentData}`]);run('recent-read',[`--test-data=${recentData}`]);
  run('recovery-write', [`--test-data=${data}`]);
  run('recovery-read', [`--test-data=${data}`, '--recover']);
  run('close', [`--test-data=${data}`], true);
  if (existsSync(join(data,'recovery.json'))) throw new Error('Резервная копия не удалена после закрытия');
  if (!readFileSync(join(data,'files','при-закрытии.svg'),'utf8').includes('<path ')) throw new Error('Закрытие не сохранило SVG');
  run('fresh', [`--test-data=${data}`, '--recover']);
  const batch=['one.svg','two.svg','three.svg'].map(name=>join(windowsData,'files',name));
  mkdirSync(join(windowsData,'files'));
  for(const path of batch)writeFileSync(path,'<svg xmlns="http://www.w3.org/2000/svg" width="420" height="200"><path d="M20 10H80V40H20Z"/></svg>');
  run('windows-startup',[`--test-data=${windowsData}`,'--test-lock',batch[0],...batch]);
  run('windows-recovery-write',[`--test-data=${windowsData}`]);
  run('windows-recovery-read',[`--test-data=${windowsData}`,'--recover'],true);
  if(readdirSync(windowsData).some(name=>/^recovery.*\.json$/.test(name)))throw new Error('Остались резервные копии закрытых окон');
  for(const name of ['первое-восстановлено.svg','второе-восстановлено.svg'])if(!readFileSync(join(windowsData,'files',name),'utf8').includes('<path '))throw new Error('Не сохранён рисунок окна: '+name);
  console.log('Проверены SVG, отмена диалогов, внешние правки, восстановление, закрытие и пустой запуск.');
} finally { rmSync(languageData,{recursive:true,force:true});rmSync(data, { recursive:true, force:true });rmSync(recentData,{recursive:true,force:true});rmSync(windowsData,{recursive:true,force:true}); }
