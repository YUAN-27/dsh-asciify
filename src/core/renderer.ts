import type { DecodedFrameView, FrameAssetMeta, RenderOptions } from './types.ts';

export interface RendererStats {
  drawCount: number;
  lastMs: number;
  medianMs: number;
  p95Ms: number;
  cols: number;
  rows: number;
  drawCalls: number;
  dpr: number;
  atlasLevels: number;
  hysteresisResets: number;
  cellWidth: number;
  lineHeight: number;
}

const DOT_ATLAS_LEVELS = 24;
const PERF_WINDOW = 120;

/**
 * 构建 256 项亮度查找表（0 固定保留给透明，1..255 映射为 1..255）。
 */
export function buildLumaLut(options: Pick<RenderOptions, 'brightness' | 'contrast' | 'gamma' | 'invert'>): Uint8Array {
  const lut = new Uint8Array(256);
  const brightnessOffset = options.brightness / 100;
  const contrast = Math.max(0.2, Math.min(3, options.contrast));
  const invGamma = 1 / Math.max(0.3, Math.min(3, options.gamma));

  lut[0] = 0; // 0 语义固定为完全透明
  for (let i = 1; i <= 255; i++) {
    let v = (i - 1) / 254;
    if (options.invert) {
      v = 1 - v;
    }
    v = (v - 0.5) * contrast + 0.5 + brightnessOffset;
    if (v <= 0) v = 0;
    if (v >= 1) v = 1;
    v = Math.pow(v, invGamma);
    lut[i] = Math.max(1, Math.min(255, Math.round(v * 254) + 1));
  }
  return lut;
}

function getInkRgb(theme: RenderOptions['theme']): readonly [number, number, number] {
  // 延续 DSH 原生低对比度炭灰/银灰质感，浅色模式自动反转墨色
  return theme === 'dark' ? [208, 213, 224] : [36, 42, 54];
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export class AsciifyRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly fontFamily: string;

  private lut: Uint8Array | null = null;
  private lutKey = '';

  private dotAtlas: HTMLCanvasElement | null = null;
  private dotAtlasKey = '';
  private dotAtlasTilePx = 0;

  private prevLevels: Uint8Array | null = null;
  private prevStateKey = '';

  private drawTimes: number[] = [];
  private drawCount = 0;
  private lastMs = 0;
  private lastDrawCalls = 0;
  private lastCols = 0;
  private lastRows = 0;
  private lastDpr = 1;
  private lastCellWidth = 0;
  private lastLineHeight = 0;
  private hysteresisResets = 0;

  private cssWidth = 0;
  private cssHeight = 0;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, fontFamily = "'JetBrains Mono', 'Cascadia Mono', 'SFMono-Regular', Consolas, monospace") {
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) {
      throw new Error('Failed to acquire 2D canvas context');
    }
    this.canvas = canvas;
    this.ctx = ctx;
    this.fontFamily = fontFamily;
    this.syncSize();
  }

  /**
   * 同步画布 CSS 尺寸与内部分辨率（DPR 上限为 2）。
   * 返回尺寸是否发生变化。
   */
  syncSize(): boolean {
    if (this.disposed) return false;
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const backingW = Math.round(width * dpr);
    const backingH = Math.round(height * dpr);
    const changed =
      this.cssWidth !== width ||
      this.cssHeight !== height ||
      this.canvas.width !== backingW ||
      this.canvas.height !== backingH ||
      this.lastDpr !== dpr;

    if (changed) {
      this.cssWidth = width;
      this.cssHeight = height;
      this.lastDpr = dpr;
      this.canvas.width = backingW;
      this.canvas.height = backingH;
      this.resetHysteresis();
    }
    return changed;
  }

  clear(): void {
    if (this.disposed) return;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.lastDrawCalls = 0;
  }

  resetHysteresis(): void {
    this.prevLevels = null;
    this.prevStateKey = '';
    this.hysteresisResets += 1;
  }

  renderFrame(
    frame: DecodedFrameView,
    meta: FrameAssetMeta,
    options: RenderOptions,
    frameWrapped = false
  ): void {
    if (this.disposed) return;
    const start = performance.now();
    this.syncSize();

    const dpr = this.lastDpr;
    const cssW = this.cssWidth;
    const cssH = this.cssHeight;
    const ctx = this.ctx;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    // 1. 更新 LUT（仅在映射参数变化时重建）
    const nextLutKey = `${options.brightness}|${options.contrast}|${options.gamma}|${options.invert ? 1 : 0}`;
    if (nextLutKey !== this.lutKey || !this.lut) {
      this.lut = buildLumaLut(options);
      this.lutKey = nextLutKey;
    }
    const lut = this.lut;

    // 2. 判定是否需要重置滞回历史
    const charset = options.charset.length >= 2 ? options.charset : ' .:-=+*#%@';
    const stateKey = [
      meta.id,
      meta.width,
      meta.height,
      options.style,
      options.theme,
      nextLutKey,
      charset,
      options.hysteresis ? 1 : 0,
      options.hysteresisBand.toFixed(3),
    ].join('|');

    if (frameWrapped || stateKey !== this.prevStateKey) {
      this.prevLevels = null;
      this.prevStateKey = stateKey;
      this.hysteresisResets += 1;
    }

    const baseOpacity = clamp(options.opacity, 0, 1);
    const drawCalls =
      options.style === 'dot-matrix'
        ? this.drawDotMatrix(frame, meta, lut, options, baseOpacity, cssW, cssH, dpr)
        : this.drawAscii(frame, meta, lut, options, charset, baseOpacity, cssW, cssH);

    const elapsed = performance.now() - start;
    this.drawCount += 1;
    this.lastMs = elapsed;
    this.lastDrawCalls = drawCalls;
    this.drawTimes.push(elapsed);
    if (this.drawTimes.length > PERF_WINDOW) {
      this.drawTimes.shift();
    }
  }

  private drawDotMatrix(
    frame: DecodedFrameView,
    meta: FrameAssetMeta,
    lut: Uint8Array,
    options: RenderOptions,
    baseOpacity: number,
    cssW: number,
    cssH: number,
    dpr: number
  ): number {
    const srcW = meta.width;
    const srcH = meta.height;
    const padding = Math.min(cssW, cssH) * 0.04;
    const availW = Math.max(1, cssW - padding * 2);
    const availH = Math.max(1, cssH - padding * 2);

    const cell = Math.min(availW / srcW, availH / srcH);
    const drawW = cell * srcW;
    const drawH = cell * srcH;
    const offsetX = (cssW - drawW) * 0.5;
    const offsetY = (cssH - drawH) * 0.5;

    this.lastCols = srcW;
    this.lastRows = srcH;
    this.lastCellWidth = cell;
    this.lastLineHeight = cell;

    const tilePx = Math.max(4, Math.ceil(cell * dpr));
    this.ensureDotAtlas(options.theme, tilePx);
    const atlas = this.dotAtlas!;

    const ctx = this.ctx;
    ctx.globalAlpha = baseOpacity;
    if (options.showBounds) {
      ctx.save();
      ctx.strokeStyle = options.theme === 'dark' ? 'rgba(208,213,224,0.18)' : 'rgba(36,42,54,0.18)';
      ctx.lineWidth = 1;
      ctx.strokeRect(offsetX, offsetY, drawW, drawH);
      ctx.restore();
    }

    const total = srcW * srcH;
    const useHysteresis = options.hysteresis;
    const prev = this.ensurePrevLevels(total, useHysteresis);
    const band = clamp(options.hysteresisBand, 0, 0.45);
    const maxLevel = DOT_ATLAS_LEVELS - 1;
    const luma = frame.luma;
    const alpha = frame.alpha;

    let drawCalls = 0;
    for (let y = 0; y < srcH; y++) {
      const rowOffset = y * srcW;
      const py = offsetY + y * cell;
      for (let x = 0; x < srcW; x++) {
        const idx = rowOffset + x;
        const rawLuma = luma[idx];
        const a = alpha ? alpha[idx] : 255;

        let level = 0;
        if (rawLuma !== 0 && a > 4) {
          const mapped = lut[rawLuma];
          const normalized = ((mapped - 1) / 254) * (a / 255);
          level = this.quantize(normalized, maxLevel, prev ? prev[idx] : -1, useHysteresis, band);
        } else if (prev) {
          prev[idx] = 0;
        }

        if (prev) {
          prev[idx] = level;
        }
        if (level > 0) {
          ctx.drawImage(atlas, level * tilePx, 0, tilePx, tilePx, offsetX + x * cell, py, cell, cell);
          drawCalls += 1;
        }
      }
    }

    ctx.globalAlpha = 1;
    return drawCalls;
  }

  private drawAscii(
    frame: DecodedFrameView,
    meta: FrameAssetMeta,
    lut: Uint8Array,
    options: RenderOptions,
    charset: string,
    baseOpacity: number,
    cssW: number,
    cssH: number
  ): number {
    const srcW = meta.width;
    const srcH = meta.height;
    const cols = srcW;

    const padding = Math.min(cssW, cssH) * 0.04;
    const availW = Math.max(1, cssW - padding * 2);
    const availH = Math.max(1, cssH - padding * 2);

    const ctx = this.ctx;
    // 用 100px 基准字号测量真实等宽步长比例，避免小字号取整误差
    const probeSize = 100;
    ctx.font = `500 ${probeSize}px ${this.fontFamily}`;
    const probeWidth = Math.max(1, ctx.measureText('M').width);
    const glyphAspect = probeWidth / probeSize; // cw / fontSize
    const lineHeightRatio = 1.16;

    // 约束在可用宽与可用高之内反推字号，再按实测 cw / lh 计算 ASCII 行数
    const fontByWidth = availW / (cols * glyphAspect);
    const idealRows = Math.max(1, Math.round((cols * glyphAspect * srcH) / (srcW * lineHeightRatio)));
    const fontByHeight = availH / (idealRows * lineHeightRatio);
    const fontSize = Math.max(4, Math.min(fontByWidth, fontByHeight));

    ctx.font = `500 ${fontSize}px ${this.fontFamily}`;
    const cw = Math.max(1, ctx.measureText('M').width);
    const lh = Math.max(1, fontSize * lineHeightRatio);
    // 按 plan.revised.md 公式：rows = max(1, round(C * cw * H / (W * lh)))
    const rows = Math.max(1, Math.round((cols * cw * srcH) / (srcW * lh)));

    const drawW = cols * cw;
    const drawH = rows * lh;
    const offsetX = (cssW - drawW) * 0.5;
    const offsetY = (cssH - drawH) * 0.5;

    this.lastCols = cols;
    this.lastRows = rows;
    this.lastCellWidth = cw;
    this.lastLineHeight = lh;

    if (options.showBounds) {
      ctx.save();
      ctx.strokeStyle = options.theme === 'dark' ? 'rgba(208,213,224,0.18)' : 'rgba(36,42,54,0.18)';
      ctx.lineWidth = 1;
      ctx.strokeRect(offsetX, offsetY, drawW, drawH);
      ctx.restore();
    }

    const [r, g, b] = getInkRgb(options.theme);
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${baseOpacity})`;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';

    const useHysteresis = options.hysteresis;
    const prev = this.ensurePrevLevels(cols * rows, useHysteresis);
    const band = clamp(options.hysteresisBand, 0, 0.45);
    const maxLevel = charset.length - 1;
    const luma = frame.luma;
    const alpha = frame.alpha;

    let drawCalls = 0;
    for (let ry = 0; ry < rows; ry++) {
      // 按行覆盖范围做 Alpha 加权合并采样
      const y0 = (ry * srcH) / rows;
      const y1 = ((ry + 1) * srcH) / rows;
      const syStart = Math.floor(y0);
      const syEnd = Math.min(srcH, Math.ceil(y1));

      let line = '';
      let hasInk = false;
      const outRowOffset = ry * cols;

      for (let x = 0; x < cols; x++) {
        let weightedSum = 0;
        let weightTotal = 0;
        let coverageTotal = 0;
        let slotTotal = 0;

        for (let sy = syStart; sy < syEnd; sy++) {
          const cov = Math.min(sy + 1, y1) - Math.max(sy, y0);
          if (cov <= 0) continue;
          slotTotal += cov;

          const idx = sy * srcW + x;
          const rawLuma = luma[idx];
          if (rawLuma === 0) continue;
          const aNorm = alpha ? alpha[idx] / 255 : 1;
          if (aNorm <= 0.01) continue;

          const w = cov * aNorm;
          weightedSum += lut[rawLuma] * w;
          weightTotal += w;
          coverageTotal += w;
        }

        const outIdx = outRowOffset + x;
        let level = 0;
        if (weightTotal > 0 && slotTotal > 0) {
          const avgMapped = weightedSum / weightTotal;
          const effectiveCoverage = Math.min(1, coverageTotal / slotTotal);
          const normalized = ((avgMapped - 1) / 254) * effectiveCoverage;
          level = this.quantize(normalized, maxLevel, prev ? prev[outIdx] : -1, useHysteresis, band);
        }

        if (prev) {
          prev[outIdx] = level;
        }
        if (level > 0) {
          hasInk = true;
        }
        line += charset[level] ?? ' ';
      }

      if (hasInk) {
        // 按行批量绘制，将上万次 fillText 压至数十次
        ctx.fillText(line, offsetX, offsetY + ry * lh);
        drawCalls += 1;
      }
    }

    return drawCalls;
  }

  private ensurePrevLevels(size: number, enabled: boolean): Uint8Array | null {
    if (!enabled) {
      this.prevLevels = null;
      return null;
    }
    if (!this.prevLevels || this.prevLevels.length !== size) {
      this.prevLevels = new Uint8Array(size);
      this.prevLevels.fill(255); // 255 作为“未初始化”哨兵
    }
    return this.prevLevels;
  }

  private quantize(
    normalized: number,
    maxLevel: number,
    prevLevel: number,
    useHysteresis: boolean,
    band: number
  ): number {
    const v = clamp(normalized, 0, 1);
    if (v <= 0.005) return 0;
    const scaled = v * maxLevel;
    const candidate = Math.max(0, Math.min(maxLevel, Math.round(scaled)));

    if (!useHysteresis || prevLevel < 0 || prevLevel > maxLevel || candidate === prevLevel) {
      return candidate;
    }
    // 只有跨越边界并超出半个滞回缓冲带才允许跳变，消除闪烁
    const diff = Math.abs(scaled - prevLevel);
    return diff >= 0.5 + band ? candidate : prevLevel;
  }

  private ensureDotAtlas(theme: RenderOptions['theme'], tilePx: number): void {
    const key = `${theme}|${tilePx}`;
    if (this.dotAtlas && this.dotAtlasKey === key && this.dotAtlasTilePx === tilePx) {
      return;
    }
    const atlas = document.createElement('canvas');
    atlas.width = tilePx * DOT_ATLAS_LEVELS;
    atlas.height = tilePx;
    const actx = atlas.getContext('2d');
    if (!actx) {
      throw new Error('Failed to create dot atlas context');
    }

    const [r, g, b] = getInkRgb(theme);
    const half = tilePx * 0.5;
    const maxRadius = tilePx * 0.44;
    const minRadius = Math.max(0.6, tilePx * 0.14);

    for (let level = 1; level < DOT_ATLAS_LEVELS; level++) {
      const t = level / (DOT_ATLAS_LEVELS - 1);
      const radius = minRadius + (maxRadius - minRadius) * Math.pow(t, 0.72);
      const alpha = 0.14 + 0.86 * Math.pow(t, 0.85);
      actx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
      actx.beginPath();
      actx.arc(level * tilePx + half, half, radius, 0, Math.PI * 2);
      actx.fill();
    }

    this.dotAtlas = atlas;
    this.dotAtlasKey = key;
    this.dotAtlasTilePx = tilePx;
  }

  getStats(): RendererStats {
    const sorted = this.drawTimes.slice().sort((a, b) => a - b);
    const medianMs = sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.5)] : 0;
    const p95Ms = sorted.length > 0 ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
    return {
      drawCount: this.drawCount,
      lastMs: this.lastMs,
      medianMs,
      p95Ms,
      cols: this.lastCols,
      rows: this.lastRows,
      drawCalls: this.lastDrawCalls,
      dpr: this.lastDpr,
      atlasLevels: DOT_ATLAS_LEVELS,
      hysteresisResets: this.hysteresisResets,
      cellWidth: this.lastCellWidth,
      lineHeight: this.lastLineHeight,
    };
  }

  dispose(): void {
    this.disposed = true;
    this.clear();
    this.dotAtlas = null;
    this.lut = null;
    this.prevLevels = null;
    this.drawTimes = [];
  }
}
