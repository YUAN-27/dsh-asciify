export type PerfTier = 'high' | 'balanced' | 'low';

export interface PerfTierProfile {
  readonly tier: PerfTier;
  readonly maxDpr: number;
  readonly cellScale: number;
  readonly minFrameIntervalMs: number;
  readonly starfieldIntervalMs: number;
}

const PROFILES: Record<PerfTier, PerfTierProfile> = {
  high: {
    tier: 'high',
    maxDpr: 1.5,
    cellScale: 1.0,
    minFrameIntervalMs: 0,
    starfieldIntervalMs: 42,
  },
  balanced: {
    tier: 'balanced',
    maxDpr: 1.25,
    cellScale: 1.18,
    minFrameIntervalMs: 24,
    starfieldIntervalMs: 66,
  },
  low: {
    tier: 'low',
    maxDpr: 1.0,
    cellScale: 1.4,
    minFrameIntervalMs: 33,
    starfieldIntervalMs: 100,
  },
};

const SOFTWARE_RENDERER_RE = /swiftshader|llvmpipe|softpipe|basic render driver|software|mesa offscreen|angle.*warp/i;

export function getPerfProfile(tier: PerfTier): PerfTierProfile {
  return PROFILES[tier];
}

/**
 * 探测初始 GPU / 设备性能档位：
 * - 识别软件渲染器（SwiftShader / llvmpipe / WARP）直接归入 low 档
 * - 结合逻辑核心数与设备内存提示，避免低端设备高分屏首帧过载
 */
export function detectInitialPerfTier(gl?: WebGL2RenderingContext | null): PerfTier {
  try {
    if (gl) {
      let rendererStr = '';
      const dbg = gl.getExtension?.('WEBGL_debug_renderer_info');
      if (dbg) {
        const raw = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
        if (typeof raw === 'string') rendererStr = raw;
      }
      if (!rendererStr) {
        const raw = gl.getParameter(gl.RENDERER);
        if (typeof raw === 'string') rendererStr = raw;
      }
      if (rendererStr && SOFTWARE_RENDERER_RE.test(rendererStr)) {
        return 'low';
      }
    }
  } catch {
    // Ignore restricted WebGL parameter queries.
  }

  try {
    const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : undefined;
    const cores = nav?.hardwareConcurrency;
    const mem = nav?.deviceMemory;
    if ((typeof cores === 'number' && cores > 0 && cores <= 2) || (typeof mem === 'number' && mem > 0 && mem <= 2)) {
      return 'low';
    }
    if ((typeof cores === 'number' && cores > 0 && cores <= 4) || (typeof mem === 'number' && mem > 0 && mem <= 4)) {
      return 'balanced';
    }
  } catch {
    // Ignore navigator access failures in sandboxed contexts.
  }

  return 'high';
}

/**
 * 基于滚动帧耗时的自适应画质降级控制器（带迟滞防抖）：
 * - 仅在连续多个采样窗口超出预算时阶梯降档，避免在临界点反复抖动
 */
export class AdaptiveQualityController {
  private tier: PerfTier;
  private emaMs = 8;
  private slowSamples = 0;
  private fastSamples = 0;

  constructor(initialTier: PerfTier = 'high') {
    this.tier = initialTier;
  }

  get currentTier(): PerfTier {
    return this.tier;
  }

  get profile(): PerfTierProfile {
    return PROFILES[this.tier];
  }

  recordFrame(drawMs: number): boolean {
    if (!Number.isFinite(drawMs) || drawMs < 0) return false;
    const clamped = Math.min(120, drawMs);
    this.emaMs = this.emaMs * 0.84 + clamped * 0.16;

    const prev = this.tier;
    if (this.tier === 'high') {
      if (this.emaMs > 18) {
        this.slowSamples += 1;
        if (this.slowSamples >= 14) {
          this.tier = 'balanced';
          this.slowSamples = 0;
          this.fastSamples = 0;
        }
      } else {
        this.slowSamples = Math.max(0, this.slowSamples - 1);
      }
    } else if (this.tier === 'balanced') {
      if (this.emaMs > 26) {
        this.slowSamples += 1;
        this.fastSamples = 0;
        if (this.slowSamples >= 14) {
          this.tier = 'low';
          this.slowSamples = 0;
        }
      } else if (this.emaMs < 8) {
        this.fastSamples += 1;
        this.slowSamples = 0;
        if (this.fastSamples >= 45) {
          this.tier = 'high';
          this.fastSamples = 0;
        }
      } else {
        this.slowSamples = Math.max(0, this.slowSamples - 1);
        this.fastSamples = Math.max(0, this.fastSamples - 1);
      }
    } else if (this.emaMs < 10) {
      this.fastSamples += 1;
      if (this.fastSamples >= 60) {
        this.tier = 'balanced';
        this.fastSamples = 0;
      }
    } else {
      this.fastSamples = Math.max(0, this.fastSamples - 1);
    }

    return this.tier !== prev;
  }
}
