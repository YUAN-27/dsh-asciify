import type {
  BakedCustomAsset,
  CropRect,
  CustomMattingOptions,
  CustomPlaybackConfig,
  DecodedMediaClip,
} from './types.ts';

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function rgbLuma(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** 感知加权欧氏色距（约 0..255 量纲） */
function colorDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const rMean = (r1 + r2) * 0.5;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  const wr = 2 + rMean / 256;
  const wg = 4;
  const wb = 2 + (255 - rMean) / 256;
  return Math.sqrt((wr * dr * dr + wg * dg * dg + wb * db * db) / 9);
}

/** 自动检测并裁切上下/左右纯黑/纯白黑边（Letterbox/Pillarbox） */
export function detectLetterboxCrop(rgba: Uint8Array, width: number, height: number): CropRect {
  const isBarRow = (y: number): boolean => {
    const rowOff = y * width * 4;
    let dark = 0;
    let bright = 0;
    for (let x = 0; x < width; x++) {
      const p = rowOff + x * 4;
      if (rgba[p + 3] < 20) {
        dark++;
        continue;
      }
      const l = rgbLuma(rgba[p], rgba[p + 1], rgba[p + 2]);
      if (l <= 14) dark++;
      else if (l >= 246) bright++;
    }
    return dark / width >= 0.94 || bright / width >= 0.96;
  };

  const isBarCol = (x: number, y0: number, y1: number): boolean => {
    const h = Math.max(1, y1 - y0);
    let dark = 0;
    let bright = 0;
    for (let y = y0; y < y1; y++) {
      const p = (y * width + x) * 4;
      if (rgba[p + 3] < 20) {
        dark++;
        continue;
      }
      const l = rgbLuma(rgba[p], rgba[p + 1], rgba[p + 2]);
      if (l <= 14) dark++;
      else if (l >= 246) bright++;
    }
    return dark / h >= 0.94 || bright / h >= 0.96;
  };

  const maxTrimY = Math.floor(height * 0.32);
  let top = 0;
  while (top < maxTrimY && isBarRow(top)) top++;
  let bottom = height;
  while (bottom > height - maxTrimY && bottom - top > 16 && isBarRow(bottom - 1)) bottom--;

  const maxTrimX = Math.floor(width * 0.32);
  let left = 0;
  while (left < maxTrimX && isBarCol(left, top, bottom)) left++;
  let right = width;
  while (right > width - maxTrimX && right - left > 16 && isBarCol(right - 1, top, bottom)) right--;

  return { x: left, y: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
}

interface UpperBorderInfo {
  readonly primary: { r: number; g: number; b: number; luma: number } | null;
  readonly transparentRatio: number;
}

/**
 * 仅采样顶部 + 左右上半边框（避开人物躯干/脖子贴底边的区域），
 * 精准提取单一纯色/绿幕/蓝幕背景主色，绝不把人物下身误判为背景。
 */
function sampleUpperBorder(rgba: Uint8Array, width: number, height: number): UpperBorderInfo {
  const buckets = new Map<number, { sr: number; sg: number; sb: number; n: number }>();
  let total = 0;
  let transparent = 0;

  const sample = (x: number, y: number, recordColor: boolean) => {
    const p = (y * width + x) * 4;
    total++;
    if (rgba[p + 3] < 200) {
      transparent++;
      return;
    }
    if (!recordColor) return;
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const e = buckets.get(key);
    if (e) {
      e.sr += r;
      e.sg += g;
      e.sb += b;
      e.n++;
    } else {
      buckets.set(key, { sr: r, sg: g, sb: b, n: 1 });
    }
  };

  const ring = Math.min(2, Math.floor(Math.min(width, height) / 8));
  const upperCutY = Math.floor(height * 0.72);
  for (let t = 0; t <= ring; t++) {
    for (let x = t; x < width - t; x++) {
      sample(x, t, true);
      sample(x, height - 1 - t, false);
    }
    for (let y = t + 1; y < height - 1 - t; y++) {
      const upper = y <= upperCutY;
      sample(t, y, upper);
      sample(width - 1 - t, y, upper);
    }
  }

  let best: { sr: number; sg: number; sb: number; n: number } | null = null;
  for (const e of buckets.values()) {
    if (!best || e.n > best.n) best = e;
  }
  const primary = best
    ? (() => {
        const r = best.sr / best.n;
        const g = best.sg / best.n;
        const b = best.sb / best.n;
        return { r, g, b, luma: rgbLuma(r, g, b) };
      })()
    : null;

  return { primary, transparentRatio: total > 0 ? transparent / total : 0 };
}

function computeEdgeMap(rgba: Uint8Array, width: number, height: number): Float32Array {
  const edges = new Float32Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const l = (idx - 1) * 4;
      const r = (idx + 1) * 4;
      const u = (idx - width) * 4;
      const d = (idx + width) * 4;
      const gx = colorDist(rgba[r], rgba[r + 1], rgba[r + 2], rgba[l], rgba[l + 1], rgba[l + 2]);
      const gy = colorDist(rgba[d], rgba[d + 1], rgba[d + 2], rgba[u], rgba[u + 1], rgba[u + 2]);
      edges[idx] = Math.hypot(gx, gy);
    }
  }
  return edges;
}

/** 广播级绿幕 / 蓝幕色度抠像 + Despill 去溢色（零内存负担、躯干贴底零误伤） */
function runChromaKey(
  rgba: Uint8Array,
  width: number,
  height: number,
  channel: 'green' | 'blue',
  tolerance: number,
  feather: boolean
): MatteFrameResult {
  const n = width * height;
  const rg = new Uint8Array(n * 2);
  const tolNorm = clamp(tolerance, 0, 100) / 100;
  const highCut = 96 - tolNorm * 68;
  const lowCut = feather ? Math.max(8, highCut * 0.3) : highCut * 0.85;

  const rawAlpha = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    const srcA = rgba[p + 3];
    if (srcA < 16) continue;

    const dom = channel === 'green' ? g - Math.max(r, b) : b - Math.max(r, g);
    const keyVal = channel === 'green' ? g : b;
    const normDom = keyVal > 38 ? (dom / keyVal) * 145 : dom;
    const score = Math.max(dom, normDom * 0.88);

    if (score >= highCut) {
      rawAlpha[i] = 0;
    } else if (score <= lowCut) {
      rawAlpha[i] = srcA;
    } else {
      rawAlpha[i] = Math.round(srcA * (1 - smoothstep(lowCut, highCut, score)));
    }
  }

  // 3×3 孤立压缩飞点滤除
  const alphaOut = rawAlpha.slice();
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      let zeroN = 0;
      let solidN = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const na = rawAlpha[(y + dy) * width + (x + dx)];
          if (na <= 10) zeroN++;
          else if (na >= 220) solidN++;
        }
      }
      if (rawAlpha[i] > 10 && zeroN >= 7) alphaOut[i] = 0;
      else if (rawAlpha[i] <= 10 && solidN >= 7) alphaOut[i] = 255;
    }
  }

  let fgCount = 0;
  for (let i = 0; i < n; i++) {
    const a = alphaOut[i];
    if (a <= 8) continue;
    fgCount++;
    const p = i * 4;
    let r = rgba[p];
    let g = rgba[p + 1];
    let b = rgba[p + 2];

    // 去溢色（Despill）：消除边缘绿/蓝反光白晕
    if (channel === 'green') {
      const limit = Math.max(r, b) * 0.55 + (r + b) * 0.225;
      if (g > limit) {
        const spill = g - limit;
        g = limit;
        r = Math.min(255, r + spill * 0.08);
        b = Math.min(255, b + spill * 0.08);
      }
    } else {
      const limit = Math.max(r, g) * 0.55 + (r + g) * 0.225;
      if (b > limit) {
        const spill = b - limit;
        b = limit;
        r = Math.min(255, r + spill * 0.08);
        g = Math.min(255, g + spill * 0.08);
      }
    }

    rg[i * 2] = Math.max(1, Math.min(255, Math.round(rgbLuma(r, g, b))));
    rg[i * 2 + 1] = a;
  }

  return {
    rg,
    fgRatio: fgCount / Math.max(1, n),
    strategy: channel === 'green' ? 'chroma-green' : 'chroma-blue',
  };
}

export interface MatteFrameResult {
  readonly rg: Uint8Array;
  readonly fgRatio: number;
  readonly strategy:
    | 'none'
    | 'native-alpha'
    | 'chroma-green'
    | 'chroma-blue'
    | 'solid-backdrop'
    | 'keyed-flood';
}

/**
 * 极轻精准抠像引擎（专注单一主体 + 透明/绿幕/蓝幕/纯色背景，零重型启发式与零模型负担）：
 * 1. 透明 GIF/WebM 100% 保真；
 * 2. 绿幕 / 蓝幕自动识别 + Despill 去溢色；
 * 3. 纯色背景（黑/白/灰/自定义吸色）单色边界连通域 BFS（不抠穿内部黑眼，不误伤贴底躯干）+ 边缘去晕；
 * 4. 关闭模式：柔和渐隐边角原画。
 */
export function matteFrameRgba(
  rgba: Uint8Array,
  width: number,
  height: number,
  options: CustomMattingOptions
): MatteFrameResult {
  const n = width * height;
  const rg = new Uint8Array(n * 2);

  if (options.mode === 'none') {
    for (let y = 0; y < height; y++) {
      const ny = Math.min(y, height - 1 - y) / Math.max(1, height * 0.08);
      for (let x = 0; x < width; x++) {
        const nx = Math.min(x, width - 1 - x) / Math.max(1, width * 0.08);
        const vig = clamp(Math.min(nx, ny), 0, 1);
        const smoothVig = vig * vig * (3 - 2 * vig);
        const i = y * width + x;
        const p = i * 4;
        const a = Math.round(rgba[p + 3] * smoothVig);
        const l = Math.max(1, Math.min(255, Math.round(rgbLuma(rgba[p], rgba[p + 1], rgba[p + 2]))));
        rg[i * 2] = a > 0 ? l : 0;
        rg[i * 2 + 1] = a;
      }
    }
    return { rg, fgRatio: 1, strategy: 'none' };
  }

  const border = sampleUpperBorder(rgba, width, height);

  // 1. 透明底 GIF 原生 Alpha
  if (options.mode === 'auto' && border.transparentRatio > 0.05) {
    let fgCount = 0;
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      const a = rgba[p + 3];
      if (a > 8) {
        fgCount++;
        rg[i * 2] = Math.max(1, Math.min(255, Math.round(rgbLuma(rgba[p], rgba[p + 1], rgba[p + 2]))));
        rg[i * 2 + 1] = a;
      }
    }
    return { rg, fgRatio: fgCount / Math.max(1, n), strategy: 'native-alpha' };
  }

  const up = border.primary;

  // 2. 绿幕 / 蓝幕色度抠像（显式或自动识别）
  if (options.mode === 'chroma') {
    const isBlue = Boolean(up && up.b - Math.max(up.r, up.g) > up.g - Math.max(up.r, up.b) && up.b > 95);
    return runChromaKey(rgba, width, height, isBlue ? 'blue' : 'green', options.tolerance, options.feather);
  }
  if (options.mode === 'auto' && up) {
    if (up.g - Math.max(up.r, up.b) >= 38 && up.g >= 90) {
      return runChromaKey(rgba, width, height, 'green', options.tolerance, options.feather);
    }
    if (up.b - Math.max(up.r, up.g) >= 38 && up.b >= 90) {
      return runChromaKey(rgba, width, height, 'blue', options.tolerance, options.feather);
    }
  }

  // 3. 单色背景边界连通域洪水填充（自动纯色 / 黑底 / 白底 / 吸色）
  let bg = up ?? { r: 0, g: 0, b: 0, luma: 0 };
  let strategy: MatteFrameResult['strategy'] = 'solid-backdrop';

  if (options.mode === 'dark') {
    bg = { r: 0, g: 0, b: 0, luma: 0 };
    strategy = 'keyed-flood';
  } else if (options.mode === 'light') {
    bg = { r: 255, g: 255, b: 255, luma: 255 };
    strategy = 'keyed-flood';
  } else if (options.mode === 'eyedropper' && options.pickedRgb) {
    const [pr, pg, pb] = options.pickedRgb;
    if (pg - Math.max(pr, pb) >= 42 && pg >= 90) {
      return runChromaKey(rgba, width, height, 'green', options.tolerance, options.feather);
    }
    if (pb - Math.max(pr, pg) >= 42 && pb >= 90) {
      return runChromaKey(rgba, width, height, 'blue', options.tolerance, options.feather);
    }
    bg = { r: pr, g: pg, b: pb, luma: rgbLuma(pr, pg, pb) };
    strategy = 'keyed-flood';
  }

  const tolNorm = clamp(options.tolerance, 0, 100) / 100;
  const baseTol = 14 + tolNorm * 82;
  const distToBg = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    distToBg[i] = colorDist(rgba[p], rgba[p + 1], rgba[p + 2], bg.r, bg.g, bg.b);
  }

  const edges = computeEdgeMap(rgba, width, height);
  const bgMask = new Uint8Array(n);
  const queue = new Int32Array(n);
  let qHead = 0;
  let qTail = 0;

  const seedTol = baseTol * 1.06;
  const trySeed = (x: number, y: number) => {
    const idx = y * width + x;
    if (bgMask[idx]) return;
    if (rgba[idx * 4 + 3] < 24 || distToBg[idx] <= seedTol) {
      bgMask[idx] = 1;
      queue[qTail++] = idx;
    }
  };
  for (let x = 0; x < width; x++) {
    trySeed(x, 0);
    trySeed(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    trySeed(0, y);
    trySeed(width - 1, y);
  }

  const stepTol = Math.max(10, baseTol * 0.36);
  const edgeDam = Math.max(24, 64 - tolNorm * 24);
  const dx4 = [1, -1, 0, 0];
  const dy4 = [0, 0, 1, -1];

  while (qHead < qTail) {
    const cur = queue[qHead++];
    const cx = cur % width;
    const cy = (cur - cx) / width;
    const cp = cur * 4;
    const cr = rgba[cp];
    const cg = rgba[cp + 1];
    const cb = rgba[cp + 2];

    for (let k = 0; k < 4; k++) {
      const nx = cx + dx4[k];
      const ny = cy + dy4[k];
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const ni = ny * width + nx;
      if (bgMask[ni]) continue;

      const np = ni * 4;
      if (rgba[np + 3] < 24) {
        bgMask[ni] = 1;
        queue[qTail++] = ni;
        continue;
      }

      const dBg = distToBg[ni];
      if (edges[ni] > edgeDam && dBg > baseTol * 0.5) continue;
      const localStep = colorDist(cr, cg, cb, rgba[np], rgba[np + 1], rgba[np + 2]);
      if (dBg <= baseTol || (dBg <= baseTol * 1.22 && localStep <= stepTol)) {
        bgMask[ni] = 1;
        queue[qTail++] = ni;
      }
    }
  }

  // 清除显式指定颜色模式下封闭的纯背景镂空（如手臂内侧空隙）
  if (options.mode === 'dark' || options.mode === 'light' || options.mode === 'eyedropper') {
    const holeTol = baseTol * 0.48;
    for (let i = 0; i < n; i++) {
      if (!bgMask[i] && distToBg[i] <= holeTol && edges[i] < edgeDam * 0.65) {
        bgMask[i] = 1;
      }
    }
  }

  // 3×3 孤立噪点滤除
  const cleanedBg = bgMask.slice();
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      let bgNeighbors = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (bgMask[(y + dy) * width + (x + dx)]) bgNeighbors++;
        }
      }
      if (!bgMask[i] && bgNeighbors >= 7) cleanedBg[i] = 1;
      else if (bgMask[i] && bgNeighbors <= 1) cleanedBg[i] = 0;
    }
  }

  let fgCount = 0;
  for (let i = 0; i < n; i++) if (!cleanedBg[i]) fgCount++;
  if (fgCount < Math.max(16, n * 0.015)) {
    let maxDist = 1;
    for (let i = 0; i < n; i++) if (distToBg[i] > maxDist) maxDist = distToBg[i];
    const rescueCut = maxDist * 0.42;
    fgCount = 0;
    for (let i = 0; i < n; i++) {
      if (distToBg[i] >= rescueCut) {
        cleanedBg[i] = 0;
        fgCount++;
      }
    }
  }

  // 边缘软羽化 + 去溢色反解
  const featherOn = options.feather;
  const featherSpan = Math.max(10, baseTol * 0.55);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (cleanedBg[i]) continue;
      const p = i * 4;
      const obsLuma = rgbLuma(rgba[p], rgba[p + 1], rgba[p + 2]);
      let alpha = rgba[p + 3];

      if (featherOn) {
        let touchesBg = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            if (cleanedBg[ny * width + nx]) touchesBg++;
          }
        }
        if (touchesBg > 0) {
          const edgeRatio = clamp((distToBg[i] - baseTol * 0.55) / featherSpan, 0.22, 1);
          const softFactor = clamp(1 - touchesBg * 0.09, 0.32, 1) * edgeRatio;
          alpha = Math.round(alpha * softFactor);
        }
      }

      if (alpha <= 6) continue;
      let cleanLuma = obsLuma;
      if (featherOn && alpha < 235) {
        const aNorm = alpha / 255;
        cleanLuma = (obsLuma - (1 - aNorm) * bg.luma) / Math.max(aNorm, 0.35);
      }

      rg[i * 2] = Math.max(1, Math.min(255, Math.round(cleanLuma)));
      rg[i * 2 + 1] = Math.max(1, Math.min(255, alpha));
    }
  }

  return { rg, fgRatio: fgCount / Math.max(1, n), strategy };
}

/** 前景自适应色阶与 3×3 微反差锐化，让五官、发丝与阴影层次在 ASCII 中立体清晰 */
function enhanceForegroundTone(frames: Uint8Array[], width: number, height: number): void {
  const hist = new Uint32Array(256);
  let totalFg = 0;
  const step = Math.max(1, Math.floor(frames.length / 10));
  for (let fi = 0; fi < frames.length; fi += step) {
    const rg = frames[fi];
    for (let k = 0; k < rg.length; k += 2) {
      if (rg[k + 1] > 40) {
        hist[rg[k]]++;
        totalFg++;
      }
    }
  }
  if (totalFg < 32) return;

  let acc = 0;
  let pLo = 8;
  let pHi = 248;
  const loTarget = totalFg * 0.02;
  const hiTarget = totalFg * 0.98;
  for (let v = 1; v < 256; v++) {
    acc += hist[v];
    if (acc >= loTarget) {
      pLo = v;
      break;
    }
  }
  acc = 0;
  for (let v = 1; v < 256; v++) {
    acc += hist[v];
    if (acc >= hiTarget) {
      pHi = v;
      break;
    }
  }
  const span = Math.max(48, pHi - pLo);

  const copy = new Uint8Array(width * height);
  for (let fi = 0; fi < frames.length; fi++) {
    const rg = frames[fi];
    for (let i = 0; i < width * height; i++) copy[i] = rg[i * 2];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (rg[i * 2 + 1] <= 8) continue;
        const c = copy[i];
        let sum = c * 2;
        let wSum = 2;
        if (x > 0 && rg[(i - 1) * 2 + 1] > 40) { sum += copy[i - 1]; wSum++; }
        if (x + 1 < width && rg[(i + 1) * 2 + 1] > 40) { sum += copy[i + 1]; wSum++; }
        if (y > 0 && rg[(i - width) * 2 + 1] > 40) { sum += copy[i - width]; wSum++; }
        if (y + 1 < height && rg[(i + width) * 2 + 1] > 40) { sum += copy[i + width]; wSum++; }

        const sharpened = c + (c - sum / wSum) * 0.52;
        const stretched = clamp(((sharpened - pLo) / span) * 238 + 10, 1, 255);
        rg[i * 2] = Math.max(1, Math.min(255, Math.round(sharpened * 0.38 + stretched * 0.62)));
      }
    }
  }
}

/** 离线烘焙：绿幕/纯色精准抠像 -> 前景微反差增强 -> 防抖平滑 -> 紧致前景外接框裁切 */
export function bakeCustomAsset(
  clip: DecodedMediaClip,
  config: CustomPlaybackConfig
): BakedCustomAsset {
  const rawFrames: Uint8Array[] = [];
  for (let i = 0; i < clip.frames.length; i++) {
    const f = clip.frames[i];
    rawFrames.push(matteFrameRgba(f.rgba, f.width, f.height, config.matting).rg);
  }

  enhanceForegroundTone(rawFrames, clip.width, clip.height);

  const frames: Uint8Array[] = [];
  let byteLength = 0;
  for (let i = 0; i < rawFrames.length; i++) {
    const cur = rawFrames[i];
    if (i === 0) {
      frames.push(cur);
      byteLength += cur.byteLength;
      continue;
    }
    const prev = frames[i - 1];
    const smoothed = cur.slice();
    for (let k = 0; k < smoothed.length; k += 2) {
      const a = cur[k + 1];
      const pa = prev[k + 1];
      if (a <= 6 || pa <= 6 || Math.abs(a - pa) > 64) continue;
      const diff = Math.abs(cur[k] - prev[k]);
      const motion = diff / 26;
      const w = 0.42 / (1 + motion * motion * motion * motion);
      smoothed[k] = Math.max(1, Math.min(255, Math.round(cur[k] * (1 - w) + prev[k] * w)));
    }
    frames.push(smoothed);
    byteLength += smoothed.byteLength;
  }

  let minX = clip.width;
  let minY = clip.height;
  let maxX = -1;
  let maxY = -1;
  if (config.matting.mode !== 'none') {
    for (const rg of frames) {
      for (let y = 0; y < clip.height; y++) {
        const rowOff = y * clip.width;
        for (let x = 0; x < clip.width; x++) {
          if (rg[(rowOff + x) * 2 + 1] > 18) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
    }
  }

  let outWidth = clip.width;
  let outHeight = clip.height;
  let finalFrames: Uint8Array[] = frames;

  if (maxX > minX && maxY > minY) {
    const padX = Math.max(2, Math.round((maxX - minX + 1) * 0.04));
    const padY = Math.max(2, Math.round((maxY - minY + 1) * 0.04));
    const cx0 = Math.max(0, minX - padX);
    const cy0 = Math.max(0, minY - padY);
    const cx1 = Math.min(clip.width - 1, maxX + padX);
    const cy1 = Math.min(clip.height - 1, maxY + padY);
    const cw = cx1 - cx0 + 1;
    const ch = cy1 - cy0 + 1;
    if (cw >= 16 && ch >= 16 && cw * ch < clip.width * clip.height * 0.88) {
      outWidth = cw;
      outHeight = ch;
      finalFrames = [];
      byteLength = 0;
      for (const src of frames) {
        const dst = new Uint8Array(cw * ch * 2);
        for (let y = 0; y < ch; y++) {
          const srcRow = ((cy0 + y) * clip.width + cx0) * 2;
          dst.set(src.subarray(srcRow, srcRow + cw * 2), y * cw * 2);
        }
        finalFrames.push(dst);
        byteLength += dst.byteLength;
      }
    }
  }

  const totalDurationMs = Math.max(
    100,
    Math.round(clip.frames.reduce((acc, f) => acc + Math.max(16, f.durationMs), 0))
  );

  return {
    id: `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name: clip.name,
    width: outWidth,
    height: outHeight,
    fps: clip.fps,
    frameCount: finalFrames.length,
    durationMs: totalDurationMs,
    frames: finalFrames,
    config: {
      ...config,
      matting: {
        ...config.matting,
        pickedRgb: config.matting.pickedRgb ? [...config.matting.pickedRgb] : undefined,
      },
    },
    byteLength,
    createdAt: Date.now(),
  };
}
