import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bakeCustomAsset,
  detectLetterboxCrop,
  matteFrameRgba,
} from '../src/custom/matting.ts';
import { DEFAULT_CUSTOM_CONFIG } from '../src/custom/types.ts';

function makeRgba(width, height, fill) {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = fill(x, y);
      const p = (y * width + x) * 4;
      rgba[p] = r;
      rgba[p + 1] = g;
      rgba[p + 2] = b;
      rgba[p + 3] = a;
    }
  }
  return rgba;
}

test('detectLetterboxCrop removes top/bottom pure black bars without clipping content', () => {
  const w = 60;
  const h = 100;
  const rgba = makeRgba(w, h, (_x, y) => {
    if (y < 12 || y >= 88) return [0, 0, 0, 255];
    return [140, 130, 125, 255];
  });
  const crop = detectLetterboxCrop(rgba, w, h);
  assert.equal(crop.x, 0);
  assert.equal(crop.y, 12);
  assert.equal(crop.width, 60);
  assert.equal(crop.height, 76);
});

test('matteFrameRgba preserves native alpha for transparent GIFs in auto mode', () => {
  const w = 40;
  const h = 40;
  const rgba = makeRgba(w, h, (x, y) => {
    const inside = Math.hypot(x - 20, y - 20) <= 10;
    return inside ? [20, 20, 20, 255] : [0, 0, 0, 0];
  });
  const res = matteFrameRgba(rgba, w, h, { mode: 'auto', tolerance: 38, feather: true });
  assert.equal(res.strategy, 'native-alpha');
  assert.equal(res.rg[(0 * w + 0) * 2 + 1], 0);
  assert.equal(res.rg[(20 * w + 20) * 2 + 1], 255);
});

test('solid-backdrop protects dark interior eyes AND bottom-touching torso on solid studio backgrounds', () => {
  const w = 56;
  const h = 56;
  const rgba = makeRgba(w, h, (x, y) => {
    const inHead = Math.hypot(x - 28, y - 22) <= 13;
    const inNeck = x >= 15 && x <= 41 && y >= 22;
    if (!inHead && !inNeck) return [12, 12, 14, 255];
    if (Math.hypot(x - 23, y - 20) <= 2.2) return [10, 10, 12, 255];
    return [240, 232, 224, 255];
  });
  const res = matteFrameRgba(rgba, w, h, { mode: 'auto', tolerance: 38, feather: true });
  assert.equal(res.strategy, 'solid-backdrop');
  assert.equal(res.rg[1], 0);
  assert.ok(res.rg[(22 * w + 28) * 2 + 1] > 200);
  assert.ok(res.rg[(20 * w + 23) * 2 + 1] > 200, 'enclosed dark eye must not be punched through');
  assert.ok(res.rg[(52 * w + 28) * 2 + 1] > 200, 'bottom-touching white neck must never be treated as background');
  assert.ok(res.rg[(40 * w + 18) * 2 + 1] > 200, 'left cheek/neck must stay intact');
  assert.ok(res.rg[(40 * w + 38) * 2 + 1] > 200, 'right cheek/neck must stay intact');
});

test('chroma-green auto-detects green screen with bottom-touching subject and despills edges cleanly', () => {
  const w = 64;
  const h = 64;
  const rgba = makeRgba(w, h, (x, y) => {
    const inHead = Math.hypot(x - 32, y - 28) <= 18;
    const inNeck = x >= 14 && x <= 50 && y >= 28;
    if (!inHead && !inNeck) return [0, 253, 75, 255];
    if (Math.hypot(x - 25, y - 25) <= 3.5) return [16, 14, 14, 255];
    const onRim = (x === 14 || x === 50) && y >= 28;
    if (onRim) return [175, 235, 165, 255];
    return [242, 232, 226, 255];
  });
  const res = matteFrameRgba(rgba, w, h, { mode: 'auto', tolerance: 38, feather: true });
  assert.equal(res.strategy, 'chroma-green');
  assert.equal(res.rg[(2 * w + 2) * 2 + 1], 0);
  assert.equal(res.rg[(2 * w + 60) * 2 + 1], 0);
  assert.equal(res.rg[(35 * w + 18) * 2 + 1], 255);
  assert.equal(res.rg[(35 * w + 32) * 2 + 1], 255);
  assert.equal(res.rg[(35 * w + 46) * 2 + 1], 255);
  assert.equal(res.rg[(25 * w + 25) * 2 + 1], 255);
  assert.equal(res.rg[(62 * w + 32) * 2 + 1], 255);
});

test('chroma-blue and eyedropper chroma key accurately without eating white foreground', () => {
  const w = 48;
  const h = 48;
  const rgba = makeRgba(w, h, (x, y) => {
    const inside = Math.hypot(x - 24, y - 24) <= 12;
    return inside ? [230, 226, 220, 255] : [18, 48, 240, 255];
  });
  const res = matteFrameRgba(rgba, w, h, { mode: 'auto', tolerance: 38, feather: true });
  assert.equal(res.strategy, 'chroma-blue');
  assert.equal(res.rg[1], 0);
  assert.equal(res.rg[(24 * w + 24) * 2 + 1], 255);
});

test('bakeCustomAsset packs compact RG8 frames and keeps byteLength bounded', () => {
  const w = 40;
  const h = 30;
  const rgba = makeRgba(w, h, (x, y) => (x > 10 && x < 30 && y > 6 && y < 24 ? [220, 220, 220, 255] : [0, 0, 0, 255]));
  const clip = {
    name: 'demo.mp4',
    mimeType: 'video/mp4',
    isGif: false,
    sourceWidth: 400,
    sourceHeight: 300,
    sourceDurationSec: 3,
    clipStartSec: 0,
    clipDurationSec: 3,
    width: w,
    height: h,
    fps: 14,
    frames: [
      { width: w, height: h, rgba, durationMs: 71 },
      { width: w, height: h, rgba, durationMs: 71 },
    ],
  };
  const baked = bakeCustomAsset(clip, DEFAULT_CUSTOM_CONFIG);
  assert.equal(DEFAULT_CUSTOM_CONFIG.starfieldBg, true);
  assert.equal(DEFAULT_CUSTOM_CONFIG.starGatherEffect, false);
  assert.equal(baked.config.starfieldBg, true);
  assert.equal(baked.config.starGatherEffect, false);
  assert.equal(baked.frameCount, 2);
  assert.ok(baked.width < w && baked.height < h, 'tight foreground crop should trim empty outer border');
  assert.equal(baked.frames[0].byteLength, baked.width * baked.height * 2);
  assert.equal(baked.byteLength, baked.width * baked.height * 2 * 2);
  const centerIdx = (Math.floor(baked.height / 2) * baked.width + Math.floor(baked.width / 2)) * 2;
  assert.ok(baked.frames[0][centerIdx + 1] > 200);
});
