import { test } from 'node:test';
import assert from 'node:assert/strict';
import { processRawFrameSet, previewSingleFrame } from '../src/core/processor.ts';
import { DEFAULT_PROCESS_OPTIONS } from '../src/core/types.ts';

function raw(rows, masks) {
  return {
    id: 'test', name: 'test', mimeType: 'video/mp4', pipelineVersion: 1, createdAt: 0,
    width: rows[0].length, height: 1, fps: 15, durationSec: rows.length / 15,
    frameCount: rows.length, isStatic: rows.length === 1, hasAlpha: !!masks,
    byteLength: rows.length * rows[0].length * (masks ? 2 : 1),
    lumaFrames: rows.map(row => Uint8Array.from(row)),
    alphaFrames: masks?.map(row => Uint8Array.from(row)),
  };
}

test('threshold 18 → 80 → 18 restores the same pixels without aliasing raw data', () => {
  const input = raw([[0, 1, 18, 19, 80, 81], [0, 1, 19, 20, 81, 83]]);
  const before = structuredClone(input);
  const run = threshold => processRawFrameSet(input, {
    ...DEFAULT_PROCESS_OPTIONS, bgFilter: { mode: 'dark', threshold },
  });
  const first = run(18), high = run(80), restored = run(18);
  assert.deepEqual([...first.getFrame(0).luma], [0, 0, 0, 19, 80, 81]);
  assert.deepEqual([...high.getFrame(0).luma], [0, 0, 0, 0, 0, 81]);
  for (let i = 0; i < 2; i++) assert.deepEqual(first.getFrame(i), restored.getFrame(i));
  restored.getFrame(0).luma.fill(0);
  restored.dispose();
  assert.throws(() => restored.getFrame(0), RangeError);
  assert.deepEqual(input, before);
});

test('keying precedes area sampling, transparent pixels do not darken visible ones', () => {
  const input = raw([[200, 0, 255, 0, 100, 200]], [[255, 0, 255, 0, 255, 85]]);
  const result = processRawFrameSet(input, {
    ...DEFAULT_PROCESS_OPTIONS, gridWidth: 3, bgFilter: { mode: 'light', threshold: 18 },
  });
  assert.deepEqual([...result.getFrame(0).luma], [200, 0, 125]);
  assert.deepEqual([...result.getFrame(0).alpha], [128, 0, 170]);
  assert.equal(result.meta.byteLength, 6);
  const fractional = previewSingleFrame(raw([[10, 100, 10]]), 0, { ...DEFAULT_PROCESS_OPTIONS, gridWidth: 2 });
  assert.deepEqual([...fractional.luma], [40, 40]);
});

test('motion and alpha cuts suppress trails, bounded preview matches full processing', () => {
  const input = raw([
    [100, 20, 100, 0], [110, 220, 110, 110], [112, 220, 0, 115],
    [114, 224, 115, 117], [116, 226, 119, 120], [120, 230, 120, 122],
  ], [[255,255,255,0], [255,255,64,255], [255,255,0,255], ...Array(3).fill([255,255,255,255])]);
  const source = processRawFrameSet(input, DEFAULT_PROCESS_OPTIONS);
  const second = source.getFrame(1).luma;
  assert.ok(second[0] > 100 && second[0] < 110);
  assert.deepEqual([...second.slice(1)], [220, 110, 110]);
  assert.equal(source.getFrame(3).luma[2], 115);
  for (let i = 0; i < input.frameCount; i++) {
    assert.deepEqual(previewSingleFrame(input, i, DEFAULT_PROCESS_OPTIONS), source.getFrame(i));
  }
});
