// В окне экспорта и в SVG у рукописной формулы должны совпадать все пути.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeSvg, exportSize } from '../src/files/codec.ts';
import { MAX_INK_TOLERANCE, MAX_INK_WIDTH } from '../src/files/export-options.ts';
import { inkSample, inkSampleFrame, inkSamplePaths } from '../src/files/ink-sample.ts';

const sheet = { objects: inkSample, grid: { enabled: false, step: 30 }, view: { x: 0, y: 0, scale: 1, rotSteps: 0 } };

test('образец ручки целиком помещается в одну рамку при максимальной толщине', () => {
  const { x, y, width, height } = inkSampleFrame;
  const r = MAX_INK_WIDTH / 2;
  assert.equal(inkSample.length, 10);
  assert.equal(inkSample.reduce((sum, o) => sum + o.pts.length / 3, 0), 186);
  assert.deepEqual(inkSampleFrame, exportSize(sheet));
  for (const { ox, oy, pts } of inkSample) {
    for (let i = 0; i < pts.length; i += 3) {
      const u = ox + pts[i] - x, v = oy + pts[i + 1] - y;
      assert.ok(u >= r && u <= width - r && v >= r && v <= height - r);
    }
  }
});

test('предпросмотр формулы совпадает с SVG при каждом режиме толщины', async () => {
  for (const inkMode of ['pressure', 'per-stroke', 'uniform'] as const) {
    for (const inkTolerance of [0, 0.12, MAX_INK_TOLERANCE]) {
      const exportOptions = { quality: 'maximum', editable: false, inkMode, inkTolerance, inkWidth: MAX_INK_WIDTH } as const;
      const paths = inkSamplePaths(exportOptions);
      const svg = await encodeSvg({ ...sheet, exportOptions }, false);
      assert.deepEqual(paths.map(p => p.d), [...svg.matchAll(/<path [^>]*\bd="([^"]+)"/g)].map(m => m[1]));
      assert.ok(paths.every(p => p.world === (inkTolerance > 0)));
      if (inkMode === 'uniform') assert.ok(paths.every(p => p.width === MAX_INK_WIDTH));
      if (inkMode === 'per-stroke') assert.ok(new Set(paths.map(p => p.width)).size > 1);
      if (inkMode === 'pressure') assert.ok(paths.every(p => p.width === undefined));
    }
  }
});
