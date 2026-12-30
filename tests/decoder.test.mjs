import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { computeSamplingSize, decodeMediaFile, DecodeError } from '../src/core/decoder.ts';

const file = new File(['fixture'], 'clip.mp4', { type: 'video/mp4' });
const image = new File(['pixels'], 'still.png', { type: 'image/png' });
const code = expected => e => e instanceof DecodeError && e.code === expected;

function media(t) {
  const seeks = [];
  const video = Object.assign(new EventTarget(), {
    videoWidth: 2, videoHeight: 1, readyState: 2, duration: 0.2, stalled: false,
    pause() {}, removeAttribute() {}, load() { this.released = true; },
  });
  let time = 0;
  Object.defineProperties(video, {
    src: { set() { queueMicrotask(() => video.dispatchEvent(new Event('loadedmetadata'))); } },
    currentTime: {
      get: () => time,
      set(value) {
        seeks.push(value);
        if (time === value) return;
        time = value;
        if (!video.stalled) queueMicrotask(() => video.dispatchEvent(new Event('seeked')));
      },
    },
  });
  const canvas = {
    getContext: () => ({
      clearRect() {}, drawImage() {},
      getImageData: () => ({ data: [0, 0, 0, 255, 255, 255, 255, time ? 128 : 0] }),
    }),
  };
  globalThis.document = { createElement: tag => tag === 'video' ? video : canvas };
  const bitmap = { width: 2, height: 1, close() { this.closed = true; } };
  globalThis.createImageBitmap = async () => bitmap;
  const revoke = t.mock.method(URL, 'revokeObjectURL');
  t.after(() => {
    delete globalThis.document;
    delete globalThis.createImageBitmap;
    for (const name of ['loadedmetadata', 'loadeddata', 'seeked', 'error']) {
      assert.equal(getEventListeners(video, name).length, 0);
    }
  });
  return { video, canvas, bitmap, seeks, revoke };
}

test('sampling limits, invalid dimensions, file and format rejection before DOM access', async () => {
  assert.deepEqual(computeSamplingSize(3840, 2160), { width: 192, height: 108 });
  assert.deepEqual(computeSamplingSize(1080, 1920), { width: 108, height: 192 });
  assert.deepEqual(computeSamplingSize(50, 20), { width: 50, height: 20 });
  assert.throws(() => computeSamplingSize(0, 1), code('INVALID_DIMENSIONS'));
  assert.throws(() => computeSamplingSize(3841, 2160), code('SOURCE_TOO_LARGE'));
  await assert.rejects(decodeMediaFile({ size: 20_000_001 }), code('FILE_TOO_LARGE'));
  await assert.rejects(decodeMediaFile(new File([], 'a.gif')), code('UNSUPPORTED_FORMAT'));
});

test('video skips seek at zero, orders samples and backfills earlier alpha planes', async t => {
  const { video, seeks, revoke, canvas } = media(t);
  const progress = [];
  const raw = await decodeMediaFile(file, { taskId: 7, onProgress: p => progress.push(p) });
  assert.deepEqual(seeks, [1 / 15, 2 / 15]);
  assert.deepEqual([...raw.lumaFrames[0]], [1, 0]);
  assert.deepEqual([...raw.lumaFrames[1]], [1, 255]);
  assert.deepEqual([...raw.alphaFrames[0]], [255, 0]);
  assert.deepEqual([...raw.alphaFrames[1]], [255, 128]);
  assert.equal(raw.byteLength, 12);
  assert.deepEqual(progress.at(-1), { phase: 'done', taskId: 7, currentFrame: 3, totalFrames: 3 });
  assert.equal(revoke.mock.callCount(), 1);
  assert.equal(video.released, true);
  assert.equal(canvas.width, 0);
});

test('static image closes the bitmap and omits binary-only alpha', async t => {
  const { bitmap, canvas } = media(t);
  const raw = await decodeMediaFile(image);
  assert.equal(raw.frameCount, 1);
  assert.equal(raw.isStatic, true);
  assert.equal(raw.alphaFrames, undefined);
  assert.equal(bitmap.closed, true);
  assert.equal(canvas.height, 0);
});

test('aborting an unfinished bitmap rejects immediately and closes a late result', async t => {
  const { bitmap, canvas } = media(t);
  const controller = new AbortController();
  const deferred = Promise.withResolvers();
  globalThis.createImageBitmap = () => deferred.promise;
  const pending = decodeMediaFile(image, { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, code('ABORTED'));
  deferred.resolve(bitmap);
  await deferred.promise;
  assert.equal(bitmap.closed, true);
  assert.equal(canvas.width, undefined);
});

test('reject invalid duration or too many frames before allocating canvas', async t => {
  const { video, canvas } = media(t);
  for (const duration of [0, Infinity, NaN, 16]) {
    video.duration = duration;
    await assert.rejects(decodeMediaFile(file), code(duration === 16 ? 'DURATION_TOO_LONG' : 'INVALID_DURATION'));
  }
  video.duration = 1;
  await assert.rejects(decodeMediaFile(file, { limits: { maxFrames: 14 } }), code('DURATION_TOO_LONG'));
  assert.equal(canvas.width, undefined);
});

test('seek timeout releases URL, listeners and temporary surface', async t => {
  const { video, revoke, canvas } = media(t);
  video.stalled = true;
  await assert.rejects(decodeMediaFile(file, { limits: { seekTimeoutMs: 10 } }), code('SEEK_TIMEOUT'));
  assert.equal(video.released, true);
  assert.equal(revoke.mock.callCount(), 1);
  assert.equal(canvas.width, 0);
});

test('abort and replacement prevent stale task completion even with reused taskId', async t => {
  const { video } = media(t);
  const controller = new AbortController();
  const first = decodeMediaFile(file, { signal: controller.signal });
  controller.abort();
  await assert.rejects(first, code('ABORTED'));
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  video.stalled = true;
  const phases = [];
  const second = decodeMediaFile(file, { taskId: 5, onProgress: p => phases.push(p.phase) });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(getEventListeners(video, 'seeked').length, 1);
  const current = decodeMediaFile(image, { taskId: 5 });
  await assert.rejects(second, code('ABORTED'));
  assert.equal((await current).isStatic, true);
  assert.deepEqual(phases, ['validating', 'decoding']);
});
