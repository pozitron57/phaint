// При запуске восстанавливаем только существующие копии. Старый recovery.json идёт первым.
import { readdir } from 'node:fs/promises';
import { AtomicWriter } from './storage.ts';

/** До выдачи билета рендерер ещё не может отменить запись при ошибке заголовка. */
export async function beginRecoveryWrite(path: string, name: string, savedAt: string): Promise<AtomicWriter> {
  const writer = await AtomicWriter.create(path);
  try {
    await writer.write(new TextEncoder().encode(`{"name":${JSON.stringify(name)},"savedAt":${JSON.stringify(savedAt)},"data":`));
    return writer;
  } catch (error) {
    await writer.abort();
    throw error;
  }
}

export async function recoverySlots(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  return entries.filter(entry => entry.isFile() && /^recovery(?:-[0-9a-f-]+)?\.json$/.test(entry.name))
    .map(entry => entry.name).sort((a, b) => a === 'recovery.json' ? -1 : b === 'recovery.json' ? 1 : a.localeCompare(b));
}

/** У каждого документа своё окно. Пустой холст нужен только при запуске без документов. */
export function startupWindows(slots: readonly string[], paths: readonly string[]): { recoverySlot?: string; initialPath?: string }[] {
  if (!slots.length && !paths.length) return [{ recoverySlot: 'recovery.json' }];
  return [...slots.map(recoverySlot => ({ recoverySlot })), ...paths.map(initialPath => ({ initialPath }))];
}
