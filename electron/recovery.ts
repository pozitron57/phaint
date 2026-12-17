// При запуске восстанавливаем только существующие копии. Старый recovery.json идёт первым.
import { readdir } from 'node:fs/promises';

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
