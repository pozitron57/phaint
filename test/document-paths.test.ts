// Имена документов из Finder и командной строки. Ссылки и атомарное сохранение.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, link, symlink, writeFile, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { documentPath, DocumentPaths, launchPaths } from '../electron/document-paths.ts';

test('запуск: относительные пути считаются от папки запустившего процесса',()=>{
  assert.deepEqual(launchPaths(['--run=test.js','./урок 1.phaint','--shot=out.svg','/рисунки/а.SVG','../б.svgz','файл.txt'],'/tmp/работа'),
    ['/tmp/работа/урок 1.phaint','/рисунки/а.SVG','/tmp/б.svgz']);
  assert.deepEqual(launchPaths(['-psn_314','лист.PDF','снимок.png','--shot=test.png'],'/tmp'),['/tmp/лист.PDF','/tmp/снимок.png']);
});

test('документы: занятые пути, ссылки, замена файла, смена текущего документа и закрытие окна',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'phaint-paths-'));
  try {
    const source=join(dir,'рисунок.svg'),copy=join(dir,'новый.svg');
    const hard=join(dir,'hard.svg'),alias=join(dir,'alias.svg'),parent=join(dir,'alias');
    await writeFile(source,'a');await link(source,hard);await symlink(source,alias);await symlink(dir,parent);
    const docs=new DocumentPaths<number>();
    docs.reserve(1,await documentPath(source));
    docs.reserve(1,await documentPath(copy));
    assert.equal(docs.owner(await documentPath(source)),1);
    assert.equal(docs.owner(await documentPath(alias)),1);
    assert.equal(docs.owner(await documentPath(hard)),1);
    assert.equal(docs.owner(await documentPath(join(parent,'новый.svg'))),1,'путь занят ещё до первой записи');
    await writeFile(copy,'b');await rename(copy,source);
    assert.equal(docs.owner(await documentPath(alias)),1,'после замены путь занят');
    docs.reserve(1,await documentPath(source));
    docs.finish(1,source);
    assert.equal(docs.owner(await documentPath(hard)),undefined,'отдельный файл после замены');
    assert.equal(docs.owner(await documentPath(copy)),undefined,'временный путь освободился');
    assert.equal(docs.owner(await documentPath(alias)),1);
    docs.finish(1);
    assert.equal(docs.owner(await documentPath(source)),undefined);
  } finally {await rm(dir,{recursive:true,force:true});}
});
