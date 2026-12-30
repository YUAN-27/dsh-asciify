import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FramePlayer } from '../src/core/player.ts';

function setup(count = 10) {
  let now = 0, id = 0;
  const queue = new Map(), calls = [];
  const player = new FramePlayer({
    now: () => now,
    request(fn) { queue.set(id, fn); return id++; },
    cancel(key) { queue.delete(key); },
  });
  player.setSource({
    meta: { fps: 10, frameCount: count, isStatic: count === 1 },
    getFrame: index => ({ luma: Uint8Array.of(index) }),
  });
  player.setFrameCallback((frame, index, meta, wrapped) => {
    assert.equal(frame.luma[0], index);
    assert.equal(meta.frameCount, count);
    calls.push([index, wrapped]);
  });
  function tick(ms) {
    now += ms;
    assert.ok(queue.size <= 1);
    const pending = [...queue.values()];
    queue.clear();
    for (const fn of pending) fn(now);
  }
  return { player, tick, calls, queue };
}

test('unique rAF, no duplicate draws, fractional time survives speed changes and pause', () => {
  const { player, tick, calls, queue } = setup();
  player.play();
  player.play();
  tick(50);
  assert.deepEqual(calls, [[0, false]]);
  player.setSpeed(2);
  tick(25);
  assert.equal(player.getSnapshot().currentFrame, 1);
  tick(25);
  player.pause();
  assert.equal(queue.size, 0);
  tick(5000);
  player.play();
  tick(25);
  assert.equal(player.getSnapshot().currentFrame, 2);
  tick(160);
  assert.deepEqual(calls.at(-1), [5, true]);
  assert.equal(player.getSnapshot().droppedFrames, 2);
  assert.equal(player.getSnapshot().rafCallbacks, 5);
  player.seek(8);
  assert.deepEqual(calls.at(-1), [8, true]);
  player.dispose();
  assert.equal(queue.size, 0);
});

test('static source draws once without scheduling unless explicitly forced', () => {
  const { player, tick, calls, queue } = setup(1);
  player.play();
  tick(200);
  player.play();
  assert.equal(calls.length, 1);
  assert.equal(queue.size, 0);
  assert.equal(player.getSnapshot().isRunning, false);
  player.play(true);
  assert.equal(calls.length, 2);
});

test('loop and ping-pong report wraps and reverse without repeating endpoints', () => {
  for (const [mode, expected] of [
    ['loop', [[0,false],[1,false],[2,false],[0,true],[1,false]]],
    ['ping-pong', [[0,false],[1,false],[2,false],[1,true],[0,true]]],
  ]) {
    const { player, tick, calls } = setup(3);
    player.setLoopMode(mode);
    player.play();
    for (let i = 0; i < 4; i++) tick(100);
    assert.deepEqual(calls, expected);
    assert.equal(player.getSnapshot().loopCount, 1);
    assert.equal(player.getSnapshot().droppedFrames, 0);
  }
});
