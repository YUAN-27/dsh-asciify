import { GlobePass } from './globe.ts';
import { ScenePresentation } from './presentation.ts';
import type { MachineOutput } from '../core/types.ts';
import { parseHexRgb, relativeLuminance } from './palette.ts';
import type { CameraSnapshot, CelestialHitTarget, CelestialRenderOptions } from './types.ts';

export interface CelestialRendererStats {
  drawCount: number;
  lastMs: number;
  medianMs: number;
  p95Ms: number;
  glyphsDrawn: number;
  dpr: number;
}

const PERF_WINDOW = 90;
/** 上限 1.5：在 100%~150% Windows 缩放下 1:1 原生锐利，在 200%/4K 屏下直降 44% 填充率与显存 */
const MAX_DPR = 1.5;

/**
 * 纯 WebGL2 GPU 拟真 ASCII 地球 / 月球渲染器外壳。
 * - 关闭 depth/stencil 缓冲（省去 50% 默认帧缓冲显存）
 * - 启用 premultipliedAlpha 直通 Chromium Viz 合成快路径
 * - 零每帧 getBoundingClientRect() 强制回流，完全由 ResizeObserver 驱动
 * - 进入对话隐藏后主动回收 Swapchain 显存（1×1）
 */
export class CelestialRenderer {
  private readonly presentation: ScenePresentation;
  private readonly canvas: HTMLCanvasElement;
  private readonly globe: GlobePass;

  private cssWidth = 0;
  private cssHeight = 0;
  private dpr = 1;
  private backingReleased = false;
  private hoveredBody: CelestialHitTarget = 'space';

  private drawCount = 0;
  private lastMs = 0;
  private drawTimes: number[] = [];
  private disposed = false;

  constructor(
    canvas: HTMLCanvasElement,
    onReady?: () => void,
    mapUrls?: readonly [string, string, string]
  ) {
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'default',
    });
    if (!gl) {
      throw new Error('WebGL2 is required for the pure-ASCII celestial renderer');
    }
    this.canvas = canvas;
    this.presentation = new ScenePresentation(canvas, gl);
    this.globe = new GlobePass(
      gl,
      () => {
        if (!this.disposed) onReady?.();
      },
      mapUrls
    );
    this.syncSize();
  }

  get ready(): boolean {
    return !this.disposed && this.globe.ready;
  }

  get isPresenting(): boolean {
    return !this.disposed && this.presentation.active;
  }

  setHoveredBody(target: CelestialHitTarget): void {
    this.hoveredBody = target;
  }

  present(
    output: MachineOutput,
    snapshot: CameraSnapshot,
    reduced: boolean,
    light: boolean,
    onDone?: () => void
  ): void {
    this.presentation.update(
      output,
      reduced || !this.ready || this.backingReleased,
      (progress) => {
        if (this.disposed || this.backingReleased || !this.globe.ready) return;
        this.globe.render(
          snapshot,
          this.cssWidth,
          this.cssHeight,
          this.dpr,
          light,
          1,
          this.hoveredBody,
          progress
        );
      },
      onDone
    );
  }

  /** 仅在挂载、ResizeObserver 回调或从隐藏态唤醒时同步尺寸，热循环零 DOM 回流 */
  syncSize(explicitWidth?: number, explicitHeight?: number): boolean {
    if (this.disposed) return false;
    let rawW = explicitWidth;
    let rawH = explicitHeight;
    if (rawW === undefined || rawH === undefined) {
      const rect = this.canvas.getBoundingClientRect();
      rawW = rect.width;
      rawH = rect.height;
    }
    if (!Number.isFinite(rawW) || !Number.isFinite(rawH) || rawW < 1 || rawH < 1) {
      return false;
    }

    const width = Math.max(1, Math.round(rawW));
    const height = Math.max(1, Math.round(rawH));
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);

    const backingW = Math.round(width * dpr);
    const backingH = Math.round(height * dpr);
    const changed =
      this.backingReleased ||
      this.cssWidth !== width ||
      this.cssHeight !== height ||
      this.canvas.width !== backingW ||
      this.canvas.height !== backingH ||
      this.dpr !== dpr;

    if (changed) {
      this.backingReleased = false;
      this.cssWidth = width;
      this.cssHeight = height;
      this.dpr = dpr;
      this.canvas.width = backingW;
      this.canvas.height = backingH;
    }
    return changed;
  }

  /** 隐藏进入活跃对话后立即收缩 WebGL 后台缓冲至 1×1，彻底释放 Swapchain 显存 */
  releaseBackingStore(): void {
    if (this.disposed || this.backingReleased) return;
    this.backingReleased = true;
    this.canvas.width = 1;
    this.canvas.height = 1;
  }

  clear(): void {
    if (this.disposed) return;
    this.globe.clear();
  }

  render(snapshot: CameraSnapshot, options: CelestialRenderOptions): void {
    if (this.disposed || !this.globe.ready) return;
    const start = performance.now();
    if (this.backingReleased || this.cssWidth < 1 || this.cssHeight < 1) {
      if (!this.syncSize()) return;
    }

    const masterAlpha = Math.max(0, Math.min(1, options.stateOpacityFactor));
    if (masterAlpha <= 0.002) {
      this.globe.clear();
      this.recordPerf(performance.now() - start);
      return;
    }

    const isLight = relativeLuminance(parseHexRgb(options.bgHex)) > 0.42;
    this.globe.render(
      snapshot,
      this.cssWidth,
      this.cssHeight,
      this.dpr,
      isLight,
      masterAlpha,
      this.hoveredBody,
      0
    );

    this.recordPerf(performance.now() - start);
  }

  private recordPerf(elapsedMs: number): void {
    this.drawCount += 1;
    this.lastMs = elapsedMs;
    this.drawTimes.push(elapsedMs);
    if (this.drawTimes.length > PERF_WINDOW) {
      this.drawTimes.shift();
    }
  }

  getStats(): CelestialRendererStats {
    const sorted = this.drawTimes.slice().sort((a, b) => a - b);
    const medianMs = sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.5)] : 0;
    const p95Ms = sorted.length > 0 ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
    return {
      drawCount: this.drawCount,
      lastMs: this.lastMs,
      medianMs,
      p95Ms,
      glyphsDrawn: 0,
      dpr: this.dpr,
    };
  }

  dispose(): void {
    this.disposed = true;
    this.presentation.dispose();
    this.globe.dispose();
    this.drawTimes = [];
  }
}
