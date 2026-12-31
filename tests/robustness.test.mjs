import test from 'node:test';
import assert from 'node:assert/strict';
import { AdaptiveQualityController, detectInitialPerfTier } from '../src/celestial/perf-tier.ts';
import { CelestialRenderer } from '../src/celestial/renderer.ts';
import { CustomStageController } from '../src/custom/controller.ts';
import { CustomAsciiRenderer } from '../src/custom/renderer.ts';
import {
  computeAppearStarOpacity,
  computeCustomFrameIndex,
  computeDissolveStarOpacity,
  computeTargetPlayMs,
  LeaveJankGuard,
} from '../src/custom/stage-timing.ts';
import { classifyStorageError } from '../src/custom/storage.ts';
import { DEFAULT_CUSTOM_CONFIG } from '../src/custom/types.ts';

function createMock2dContext() {
  return {
    font: '',
    textAlign: 'left',
    textBaseline: 'top',
    fillStyle: '',
    globalAlpha: 1,
    fillText() {},
    fillRect() {},
    drawImage() {},
    save() {},
    restore() {},
    setTransform() {},
    beginPath() {},
    arc() {},
    fill() {},
    getImageData(_x, _y, w, h) {
      return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
    },
    putImageData() {},
    createImageData(w, h) {
      return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
    },
  };
}

function createMockGl(rendererString = 'ANGLE (NVIDIA GeForce RTX 4070)') {
  let lost = false;
  let programsCreated = 0;
  let texturesCreated = 0;
  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    DITHER: 0x0bd0,
    BLEND: 0x0be2,
    ONE: 1,
    ONE_MINUS_SRC_ALPHA: 0x0303,
    UNPACK_ALIGNMENT: 0x0cf5,
    TEXTURE0: 0x84c0,
    TEXTURE1: 0x84c1,
    TEXTURE2: 0x84c2,
    TEXTURE3: 0x84c3,
    TEXTURE_2D: 0x0de1,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    LINEAR: 0x2601,
    CLAMP_TO_EDGE: 0x812f,
    REPEAT: 0x2901,
    R8: 0x8229,
    RG8: 0x822b,
    RED: 0x1903,
    RG: 0x8227,
    RGB: 0x1907,
    UNSIGNED_BYTE: 0x1401,
    COLOR_BUFFER_BIT: 0x4000,
    SCISSOR_TEST: 0x0c11,
    TRIANGLES: 0x0004,
    POINTS: 0x0000,
    RENDERER: 0x1f01,
    drawingBufferWidth: 800,
    drawingBufferHeight: 600,
    isContextLost: () => lost,
    setLost(v) {
      lost = v;
    },
    getCounts: () => ({ programsCreated, texturesCreated }),
    getExtension(name) {
      return name === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 0x9246 } : null;
    },
    getParameter(param) {
      if (param === 0x9246 || param === this.RENDERER) return rendererString;
      return '';
    },
    createProgram: () => ({ id: ++programsCreated }),
    createShader: () => ({}),
    shaderSource() {},
    compileShader() {},
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    attachShader() {},
    deleteShader() {},
    linkProgram() {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => '',
    useProgram() {},
    getUniformLocation: (_p, name) => ({ name }),
    disable() {},
    enable() {},
    blendFunc() {},
    pixelStorei() {},
    createTexture: () => ({ id: ++texturesCreated }),
    activeTexture() {},
    bindTexture() {},
    texParameteri() {},
    texImage2D() {},
    texSubImage2D() {},
    uniform1i() {},
    uniform4f() {},
    viewport() {},
    clear() {},
    scissor() {},
    drawArrays() {},
    deleteTexture() {},
    deleteProgram() {},
  };
  return gl;
}

function createMockCanvas(glOrNull) {
  const listeners = new Map();
  return {
    width: 800,
    height: 600,
    clientWidth: 800,
    clientHeight: 600,
    isConnected: true,
    style: { transition: '', transform: '', opacity: '1', willChange: '' },
    getBoundingClientRect: () => ({ width: 800, height: 600, left: 0, top: 0 }),
    getContext(kind) {
      if (kind === 'webgl2') return glOrNull;
      if (kind === '2d') return createMock2dContext();
      return null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(event) {
      for (const fn of listeners.get(event.type) ?? []) fn(event);
    },
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

function withMockBrowserGlobals(fn) {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevImg = globalThis.Image;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;

  const pendingImages = [];
  const scheduledRafs = new Map();
  let nextRafId = 1;

  globalThis.document = {
    createElement(tag) {
      if (tag === 'canvas') return createMockCanvas(null);
      return { style: {} };
    },
  };
  globalThis.window = {
    devicePixelRatio: 2,
    getComputedStyle: (el) => ({ opacity: el.style?.opacity || '1' }),
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
  };
  globalThis.Image = class MockImage {
    constructor() {
      this.naturalWidth = 64;
      this.decoding = 'async';
      this._src = '';
    }
    set src(val) {
      this._src = val;
      if (val) pendingImages.push(this);
    }
    get src() {
      return this._src;
    }
  };
  globalThis.requestAnimationFrame = (cb) => {
    const id = nextRafId++;
    scheduledRafs.set(id, cb);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    scheduledRafs.delete(id);
  };

  try {
    return fn({
      flushImages() {
        while (pendingImages.length > 0) {
          const img = pendingImages.shift();
          img.onload?.();
        }
      },
      pendingRafCount: () => scheduledRafs.size,
    });
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.Image = prevImg;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancelRaf;
  }
}

test('classifyStorageError distinguishes QuotaExceededError variants from generic failures', () => {
  const domQuota = new Error('Storage full');
  domQuota.name = 'QuotaExceededError';
  assert.equal(classifyStorageError(domQuota), 'quota');

  const ffQuota = new Error('Quota reached');
  ffQuota.name = 'NS_ERROR_DOM_QUOTA_REACHED';
  assert.equal(classifyStorageError(ffQuota), 'quota');

  assert.equal(classifyStorageError({ code: 22 }), 'quota');
  assert.equal(classifyStorageError({ code: 1014 }), 'quota');
  assert.equal(classifyStorageError({ cause: { name: 'QuotaExceededError' } }), 'quota');
  assert.equal(classifyStorageError(new Error('IndexedDB transaction aborted')), 'unknown');
});

test('detectInitialPerfTier and AdaptiveQualityController step down for software/slow GPUs', () => {
  const swGl = createMockGl('Google SwiftShader');
  assert.equal(detectInitialPerfTier(swGl), 'low');

  const warpGl = createMockGl('ANGLE (Microsoft Basic Render Driver Direct3D11)');
  assert.equal(detectInitialPerfTier(warpGl), 'low');

  const quality = new AdaptiveQualityController('high');
  assert.equal(quality.profile.maxDpr, 1.5);
  for (let i = 0; i < 30; i++) quality.recordFrame(28);
  assert.equal(quality.currentTier, 'balanced');
  assert.equal(quality.profile.maxDpr, 1.25);

  for (let i = 0; i < 35; i++) quality.recordFrame(42);
  assert.equal(quality.currentTier, 'low');
  assert.equal(quality.profile.maxDpr, 1.0);
  assert.ok(quality.profile.cellScale > 1.3);
});

test('stage-timing helpers bound play duration, compute star opacity, and yield on main-thread jank', () => {
  assert.equal(computeTargetPlayMs(1200), 3400);
  assert.equal(computeTargetPlayMs(2000), 4000);
  assert.equal(computeTargetPlayMs(9000), 6200);
  assert.equal(computeCustomFrameIndex(1500, 1000, 10, 8), 5);
  assert.equal(computeAppearStarOpacity(true, 0, true), 1);
  assert.equal(computeAppearStarOpacity(true, 1, true), 0);
  assert.equal(computeDissolveStarOpacity(true, 0, false), 0);
  assert.equal(computeDissolveStarOpacity(true, 1, false), 1);

  const guard = new LeaveJankGuard(1000, true);
  assert.equal(guard.shouldYield(1016), false);
  assert.equal(guard.shouldYield(1032), false);
  assert.equal(guard.shouldYield(1110), true); // single frame > 64ms yields immediately
});

test('CelestialRenderer handles webglcontextlost and rebuilds GPU resources on webglcontextrestored', () => {
  withMockBrowserGlobals(({ flushImages }) => {
    const gl = createMockGl('ANGLE (NVIDIA GeForce RTX 4070)');
    const canvas = createMockCanvas(gl);
    let readyCalls = 0;
    let lostCalls = 0;
    let restoredCalls = 0;

    const renderer = new CelestialRenderer(
      canvas,
      () => {
        readyCalls += 1;
      },
      ['/a.jpg', '/b.jpg', '/c.jpg'],
      {
        onContextLost: () => {
          lostCalls += 1;
        },
        onContextRestored: () => {
          restoredCalls += 1;
        },
      }
    );

    assert.equal(canvas.listenerCount('webglcontextlost'), 1);
    assert.equal(canvas.listenerCount('webglcontextrestored'), 1);
    flushImages();
    assert.equal(renderer.ready, true);
    assert.equal(readyCalls, 1);

    const beforeCounts = gl.getCounts();
    let prevented = false;
    gl.setLost(true);
    canvas.dispatchEvent({
      type: 'webglcontextlost',
      preventDefault() {
        prevented = true;
      },
    });
    assert.equal(prevented, true);
    assert.equal(lostCalls, 1);
    assert.equal(renderer.ready, false);

    gl.setLost(false);
    canvas.dispatchEvent({ type: 'webglcontextrestored' });
    assert.equal(restoredCalls, 1);
    const afterCounts = gl.getCounts();
    assert.ok(afterCounts.programsCreated > beforeCounts.programsCreated);
    assert.ok(afterCounts.texturesCreated > beforeCounts.texturesCreated);

    flushImages();
    assert.equal(renderer.ready, true);
    assert.equal(readyCalls, 2);

    renderer.dispose();
    assert.equal(canvas.listenerCount('webglcontextlost'), 0);
    assert.equal(canvas.listenerCount('webglcontextrestored'), 0);
  });
});

test('CustomAsciiRenderer rebuilds program/textures on context restore and CustomStageController stops rAF on hidden', () => {
  withMockBrowserGlobals(({ pendingRafCount }) => {
    const gl = createMockGl('Google SwiftShader');
    const canvas = createMockCanvas(gl);
    const layer = { style: { display: '' } };

    // 1. Direct CustomAsciiRenderer context loss & restore
    let customLost = 0;
    let customRestored = 0;
    const direct = new CustomAsciiRenderer(canvas, {
      onContextLost: () => {
        customLost += 1;
      },
      onContextRestored: () => {
        customRestored += 1;
      },
    });
    assert.equal(direct.perfTier, 'low');
    const before = gl.getCounts();
    let prevented = false;
    gl.setLost(true);
    canvas.dispatchEvent({
      type: 'webglcontextlost',
      preventDefault() {
        prevented = true;
      },
    });
    assert.equal(prevented, true);
    assert.equal(customLost, 1);
    gl.setLost(false);
    canvas.dispatchEvent({ type: 'webglcontextrestored' });
    assert.equal(customRestored, 1);
    assert.ok(gl.getCounts().programsCreated > before.programsCreated);
    direct.dispose();

    // 2. CustomStageController stops rAF on context loss and on visibilitychange (sameSession=false)
    const stageCanvas = createMockCanvas(gl);
    const ctrl = new CustomStageController({
      layer,
      canvas: stageCanvas,
      isLight: () => false,
      isReducedMotion: () => false,
    });
    ctrl.setAsset({
      id: 'demo',
      name: 'demo.gif',
      width: 16,
      height: 16,
      fps: 10,
      frameCount: 2,
      durationMs: 2000,
      frames: [new Uint8Array(16 * 16 * 2), new Uint8Array(16 * 16 * 2)],
      config: { ...DEFAULT_CUSTOM_CONFIG, starfieldBg: true },
      byteLength: 1024,
      createdAt: Date.now(),
    });
    ctrl.setEmptyVisible(true, true);
    assert.equal(ctrl.currentPhase, 'idle-starfield');
    assert.equal(pendingRafCount(), 1);

    // Context lost cancels rAF immediately
    gl.setLost(true);
    stageCanvas.dispatchEvent({ type: 'webglcontextlost', preventDefault() {} });
    assert.equal(pendingRafCount(), 0);

    // Context restored resumes starfield rAF
    gl.setLost(false);
    stageCanvas.dispatchEvent({ type: 'webglcontextrestored' });
    assert.equal(pendingRafCount(), 1);

    // Hiding page stops all rAF and enters sleep
    ctrl.setEmptyVisible(false, false);
    assert.equal(ctrl.currentPhase, 'sleep');
    assert.equal(pendingRafCount(), 0);
    ctrl.dispose();

    // 3. WebGL2 unavailable fires onWebglUnavailable instead of silently disappearing
    const noGlCanvas = createMockCanvas(null);
    let unavailableCalled = 0;
    const failCtrl = new CustomStageController({
      layer,
      canvas: noGlCanvas,
      isLight: () => false,
      isReducedMotion: () => false,
      onWebglUnavailable: () => {
        unavailableCalled += 1;
      },
    });
    failCtrl.setEmptyVisible(true, true);
    assert.equal(unavailableCalled, 1);
    failCtrl.dispose();
  });
});
