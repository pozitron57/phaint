// Прежняя точка входа для отдельной первой сцены.
process.argv.push('--scene=1');
await import('../render.mjs');
