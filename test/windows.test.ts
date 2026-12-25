// Профили и резервные копии нескольких окон не перезаписывают друг друга.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WindowSettings } from '../electron/settings.ts';
import { beginRecoveryWrite, recoverySlots, startupWindows } from '../electron/recovery.ts';
import { AtomicWriter } from '../electron/storage.ts';
import { mergeSettings, sharedSettings } from '../src/core/settings.ts';

test('окна: старый снимок настроек сохраняет независимые изменения соседнего окна', async () => {
  const root=await mkdtemp(join(tmpdir(),'phaint-windows-'));
  try {
    const path=join(root,'settings.json'),store=new WindowSettings(path);
    const a=await store.load(1),b=await store.load(2);
    a.pen.color='#c9514e';a.keys['tool.line']=['KeyJ'];await store.save(1,a);
    b.pen.width=8;b.keys['tool.ellipse']=['KeyK'];await store.save(2,b);
    await store.save(1,a); // Штатное закрытие пишет даже неизменившийся снимок.
    const saved=JSON.parse(await readFile(path,'utf8'));
    assert.equal(saved.pen.color,'#c9514e');assert.equal(saved.pen.width,8);
    assert.deepEqual(saved.keys,{'tool.line':['KeyJ'],'tool.ellipse':['KeyK']});
    const c=await store.load(3);assert.deepEqual(c,saved);
    delete a.keys['tool.line'];await store.save(1,a);
    assert.deepEqual((await store.load(4)).keys,{'tool.ellipse':['KeyK']});
    b.pen.color='#79ad65';await store.save(2,b);
    assert.equal((await store.load(5)).pen.color,'#79ad65','явная новая правка имеет приоритет');
  } finally { await rm(root,{recursive:true,force:true}); }
});

test('окна: восстановление подхватывает все рисунки и прежний recovery.json', async () => {
  const root=await mkdtemp(join(tmpdir(),'phaint-recoveries-'));
  try {
    const empty=await recoverySlots(root);
    assert.deepEqual(empty,[]);
    assert.deepEqual(startupWindows(empty,['урок.phaint']),[{initialPath:'урок.phaint'}],
      'при открытии файла из vifm нет лишнего пустого окна');
    for(const name of ['recovery.json','recovery-abcd-1234.json','settings.json','.recovery-dead.json.tmp'])await writeFile(join(root,name),'{}');
    assert.deepEqual(await recoverySlots(root),['recovery.json','recovery-abcd-1234.json']);
    await rm(join(root,'recovery.json'));
    assert.deepEqual(await recoverySlots(root),['recovery-abcd-1234.json']);
  } finally { await rm(root,{recursive:true,force:true}); }
});

test('сбой записи заголовка автокопии сохраняет прежнюю копию и убирает временный файл', async ctx => {
  const dir = await mkdtemp(join(tmpdir(), 'phaint-recovery-header-'));
  try {
    const path = join(dir, 'recovery.json');
    await writeFile(path, 'прежний рисунок');
    ctx.mock.method(AtomicWriter.prototype, 'write', async () => { throw new Error('ENOSPC'); });
    await assert.rejects(beginRecoveryWrite(path, 'урок', new Date().toISOString()), /ENOSPC/);
    assert.equal(await readFile(path, 'utf8'), 'прежний рисунок');
    assert.deepEqual(await readdir(dir), ['recovery.json']);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('окна: отдельный холст для каждого файла macOS и каждой реальной копии после сбоя',()=>{
  assert.deepEqual(startupWindows([],[]),[{recoverySlot:'recovery.json'}],'обычный запуск с одним пустым холстом');
  const paths=['первый урок.phaint','схема.svg','копия.svgz'];
  const files=paths.map(initialPath=>({initialPath}));
  assert.deepEqual(startupWindows([],paths),files);
  const slots=['recovery.json','recovery-abcd-1234.json'];
  const recovered=slots.map(recoverySlot=>({recoverySlot}));
  assert.deepEqual(startupWindows(slots,[]),recovered);
  assert.deepEqual(startupWindows(slots,paths),[...recovered,...files]);
});

test('язык: прежний профиль, соседнее окно и повторный запуск', async () => {
  const root=await mkdtemp(join(tmpdir(),'phaint-language-'));
  try {
    const path=join(root,'settings.json');
    await writeFile(path,JSON.stringify({version:13,pen:{width:7},keys:{'file.save':['Cmd+KeyU']}}));
    const store=new WindowSettings(path);
    const first=await store.load(1),other=await store.load(2);
    assert.equal(first.language,null);
    await store.save(1,first,{language:'en'});
    other.pen.width=8;
    await store.save(2,other);
    const saved=await new WindowSettings(path).load(3);
    assert.equal(saved.language,'en');
    assert.equal(saved.pen.width,8);
    assert.deepEqual(saved.keys,{'file.save':['Cmd+KeyU']});
  } finally { await rm(root,{recursive:true,force:true}); }
});

test('версии SVG: прежний выбор остаётся в экспорте, сохранение начинается с 1.1', () => {
  const old=mergeSettings({svgVersion:'2.0'});
  assert.equal(old.saveSvgVersion,'1.1');
  assert.equal(old.svgVersion,'2.0');
  assert.equal(mergeSettings({saveSvgVersion:'3.0'}).saveSvgVersion,'1.1');
  assert.deepEqual(sharedSettings({saveSvgVersion:'3.0',svgVersion:'2.0'}),{svgVersion:'2.0'});
});

test('версии SVG: независимый выбор для сохранения и экспорта между окнами и перезапусками', async () => {
  const root=await mkdtemp(join(tmpdir(),'phaint-svg-version-'));
  try {
    const path=join(root,'settings.json');
    await writeFile(path,JSON.stringify({svgVersion:'3.0'}));
    const store=new WindowSettings(path),a=await store.load(1),b=await store.load(2);
    assert.equal(a.svgVersion,'1.1');
    await store.save(1,a,{svgVersion:'2.0'});
    await store.save(2,b);
    assert.equal((await new WindowSettings(path).load(3)).svgVersion,'2.0');
    await store.save(1,a,{saveSvgVersion:'2.0'});
    await store.save(2,b,{svgVersion:'1.1'});
    await store.save(2,b);
    const saved=await new WindowSettings(path).load(4);
    assert.equal(saved.svgVersion,'1.1');
    assert.equal(saved.saveSvgVersion,'2.0');
  } finally { await rm(root,{recursive:true,force:true}); }
});
