import { CustomAsciiRenderer } from './renderer.ts';
import type { BakedCustomAsset } from './types.ts';

const APPEAR_MS = 480;
const DISSOLVE_MS = 520;
const JANK_SINGLE_MS = 64;
const JANK_PAIR_MS = 40;

export type CustomStagePhase = 'idle-hidden' | 'appearing' | 'playing' | 'dissolving';

/**
 * 类 DSH 原生鲸鱼生命周期控制器：
 * - 静默时 0 rAF、display:none、1×1 画布（零显存零合成层）
 * - 点击空态空白处丝滑涌现（ASCII 中心波浪 + GPU 合成线程轻浮定格）
 * - 播放 1~2 轮（3.4~6.2s）后自动丝滑粒化消散；播放途中再点一次可提前丝滑收起
 * - 发送消息时立即触发加速零拷贝消散 + 主线程卡顿护盾，零卡顿收尾并彻底回收显存
 */
export class CustomStageController {
  private readonly layer: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly isLight: () => boolean;
  private readonly isReducedMotion: () => boolean;
  private readonly onActivityChange?: (active: boolean) => void;

  private renderer: CustomAsciiRenderer | null = null;
  private asset: BakedCustomAsset | null = null;
  private phase: CustomStagePhase = 'idle-hidden';
  private composing = false;
  private rafId: number | null = null;
  private anim: Animation | null = null;
  private fallbackTimer: number | null = null;
  private startTs = 0;
  private phaseStartTs = 0;
  private lastFrameTs = 0;
  private lastDrawnIndex = -1;
  private targetPlayMs = 4200;
  private disposed = false;

  constructor(options: {
    layer: HTMLElement;
    canvas: HTMLCanvasElement;
    isLight: () => boolean;
    isReducedMotion: () => boolean;
    onActivityChange?: (active: boolean) => void;
  }) {
    this.layer = options.layer;
    this.canvas = options.canvas;
    this.isLight = options.isLight;
    this.isReducedMotion = options.isReducedMotion;
    this.onActivityChange = options.onActivityChange;
    this.sleepLayer();
  }

  get currentPhase(): CustomStagePhase {
    return this.phase;
  }

  get isActive(): boolean {
    return this.phase !== 'idle-hidden';
  }

  getAsset(): BakedCustomAsset | null {
    return this.asset;
  }

  setAsset(asset: BakedCustomAsset | null): void {
    this.asset = asset;
    if (!asset) {
      this.stopImmediate();
      return;
    }
    // 短素材播 2 轮，中长素材播 1 轮，自然落在 3.4s ~ 6.2s 节奏区间
    const singleMs = Math.max(800, asset.durationMs);
    const desired = singleMs <= 2400 ? singleMs * 2 : singleMs;
    this.targetPlayMs = Math.max(3400, Math.min(6200, desired));
    this.lastDrawnIndex = -1;
    if (this.phase === 'playing') {
      this.renderCurrent(1, 0, performance.now());
    }
  }

  syncSize(width?: number, height?: number): void {
    if (this.phase === 'idle-hidden' || this.phase === 'dissolving') return;
    if (this.renderer?.syncSize(width, height) && this.asset) {
      this.renderCurrent(this.phase === 'appearing' ? 0.5 : 1, 0, performance.now());
    }
  }

  setComposing(composing: boolean): void {
    this.composing = composing;
    if (this.phase === 'playing' && !this.anim) {
      this.canvas.style.transition = 'opacity 260ms ease';
      this.canvas.style.opacity = composing ? '0.35' : '1';
    }
  }

  refreshTheme(): void {
    if (this.phase === 'playing' && this.asset) {
      this.renderCurrent(1, 0, performance.now());
    }
  }

  /** 点击空态空白：静默则丝滑召唤，播放中则丝滑收起 */
  toggleSummon(): boolean {
    if (this.disposed || !this.asset) return false;
    if (this.phase === 'idle-hidden' || this.phase === 'dissolving') {
      this.summon();
      return true;
    }
    this.dismiss(false);
    return true;
  }

  /** 主动召唤一次展示（如用户刚保存新素材后立即预览效果） */
  summon(): void {
    if (this.disposed || !this.asset) return;
    this.cancelTimersAndAnim();
    if (!this.renderer) {
      try {
        this.renderer = new CustomAsciiRenderer(this.canvas);
      } catch (err) {
        console.warn('[dsh-asciify] Custom WebGL2 init failed:', err);
        return;
      }
    }

    this.layer.style.display = '';
    this.canvas.style.willChange = 'transform, opacity';
    this.canvas.style.transform = '';
    this.renderer.syncSize();
    this.onActivityChange?.(true);

    const targetOpacity = this.composing ? 0.35 : 1;
    const now = performance.now();
    this.startTs = now;
    this.phaseStartTs = now;
    this.lastFrameTs = now;
    this.lastDrawnIndex = -1;

    if (this.isReducedMotion()) {
      this.phase = 'playing';
      this.canvas.style.transition = 'none';
      this.canvas.style.opacity = String(targetOpacity);
      this.renderer.render(this.asset, 0, {
        light: this.isLight(),
        appear: 1,
        dissolve: 0,
        opacity: 1,
        timeSec: 0,
      });
      return;
    }

    this.phase = 'appearing';
    this.canvas.style.transition = 'none';
    this.canvas.style.opacity = String(targetOpacity);

    // 轨道 A：GPU 合成线程柔和上浮定格
    if (typeof this.canvas.animate === 'function') {
      const anim = this.canvas.animate(
        [
          { opacity: 0, transform: 'translate3d(0px, 12px, 0px) scale(0.972)' },
          { opacity: targetOpacity, transform: 'translate3d(0px, 0px, 0px) scale(1)' },
        ],
        {
          duration: APPEAR_MS,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        }
      );
      this.anim = anim;
      anim.onfinish = () => {
        if (this.anim === anim) this.anim = null;
      };
      anim.oncancel = () => {
        if (this.anim === anim) this.anim = null;
      };
    }

    this.rafId = requestAnimationFrame(this.tickActive);
  }

  /** 丝滑消散退场（发消息时 fast=true 略微加速并带主线程卡顿护盾） */
  dismiss(fast = false): void {
    if (this.disposed || this.phase === 'idle-hidden') return;
    if (this.phase === 'dissolving') return;

    const fromOpacity = this.readVisualOpacity();
    this.cancelTimersAndAnim();

    if (this.isReducedMotion() || !this.asset || !this.renderer || fromOpacity <= 0.01) {
      this.stopImmediate();
      return;
    }

    this.phase = 'dissolving';
    const duration = fast ? 420 : DISSOLVE_MS;
    const freezeFrameIdx = this.computeFrameIndex(performance.now());
    this.canvas.style.transition = 'none';
    this.canvas.style.opacity = String(fromOpacity);

    const finish = () => {
      this.stopImmediate();
    };

    // 轨道 A：GPU 合成线程漂移淡出，React 阻塞时依然 60/120Hz
    if (typeof this.canvas.animate === 'function') {
      const anim = this.canvas.animate(
        [
          { opacity: fromOpacity, transform: 'translate3d(0px, 0px, 0px) scale(1)' },
          { opacity: fromOpacity * 0.9, transform: 'translate3d(6px, -8px, 0px) scale(1.008)', offset: 0.6 },
          { opacity: 0, transform: 'translate3d(12px, -16px, 0px) scale(1.018)' },
        ],
        {
          duration,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'forwards',
        }
      );
      this.anim = anim;
      anim.onfinish = finish;
      anim.oncancel = () => {
        if (this.anim === anim) this.anim = null;
      };
    } else {
      this.fallbackTimer = window.setTimeout(finish, duration);
    }

    // 轨道 B：原位零拷贝 ASCII 粒化消散 + 卡顿护盾
    const launchTs = performance.now();
    let firstTs = 0;
    let prevTs = 0;
    let slowStreak = 0;

    const tickDissolve = (now: number) => {
      this.rafId = null;
      if (this.disposed || this.phase !== 'dissolving' || !this.asset || !this.renderer) return;

      if (firstTs === 0) {
        if (this.anim && now - launchTs > 120) return;
        firstTs = now;
        prevTs = now;
      } else {
        const dt = now - prevTs;
        prevTs = now;
        if (dt > JANK_SINGLE_MS) return;
        if (dt > JANK_PAIR_MS) {
          if (++slowStreak >= 2) return;
        } else {
          slowStreak = 0;
        }
      }

      const raw = Math.min(1, Math.max(0, (now - launchTs) / duration));
      if (raw >= 1) {
        if (!this.anim) finish();
        return;
      }

      this.renderer.render(this.asset, freezeFrameIdx, {
        light: this.isLight(),
        appear: 1,
        dissolve: raw,
        opacity: 1,
        timeSec: (now - this.startTs) / 1000,
      });
      this.rafId = requestAnimationFrame(tickDissolve);
    };

    this.rafId = requestAnimationFrame(tickDissolve);
  }

  /** 立即停止并回收全部显存与合成层（切会话 / 禁用 / 卸载时调用） */
  stopImmediate(): void {
    this.cancelTimersAndAnim();
    const wasActive = this.phase !== 'idle-hidden';
    this.phase = 'idle-hidden';
    this.sleepLayer();
    if (wasActive) {
      this.onActivityChange?.(false);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.cancelTimersAndAnim();
    this.phase = 'idle-hidden';
    this.renderer?.dispose();
    this.renderer = null;
  }

  private readonly tickActive = (now: number): void => {
    this.rafId = null;
    if (this.disposed || !this.asset || !this.renderer) return;
    if (this.phase !== 'appearing' && this.phase !== 'playing') return;

    const elapsedTotal = now - this.startTs;

    if (this.phase === 'appearing') {
      const p = Math.min(1, Math.max(0, (now - this.phaseStartTs) / APPEAR_MS));
      const eased = 1 - Math.pow(1 - p, 2);
      this.renderCurrent(eased, 0, now);
      if (p >= 1) {
        this.phase = 'playing';
        this.phaseStartTs = now;
      }
      this.rafId = requestAnimationFrame(this.tickActive);
      return;
    }

    // 播放期：到期自动丝滑消散
    if (elapsedTotal >= APPEAR_MS + this.targetPlayMs) {
      this.dismiss(false);
      return;
    }

    // 仅在真实帧索引变化时重绘（12~15 FPS），其余 vsync 直接跳过，CPU/GPU 开销直降 75%！
    const nextIdx = this.computeFrameIndex(now);
    const minGap = this.composing ? 90 : 0;
    if (nextIdx !== this.lastDrawnIndex && now - this.lastFrameTs >= minGap) {
      this.lastDrawnIndex = nextIdx;
      this.lastFrameTs = now;
      this.renderer.render(this.asset, nextIdx, {
        light: this.isLight(),
        appear: 1,
        dissolve: 0,
        opacity: 1,
        timeSec: elapsedTotal / 1000,
      });
    }

    this.rafId = requestAnimationFrame(this.tickActive);
  };

  private computeFrameIndex(now: number): number {
    if (!this.asset || this.asset.frameCount <= 1) return 0;
    const elapsedSec = Math.max(0, (now - this.startTs) / 1000);
    return Math.floor(elapsedSec * this.asset.fps) % this.asset.frameCount;
  }

  private renderCurrent(appear: number, dissolve: number, now: number): void {
    if (!this.asset || !this.renderer) return;
    const idx = this.computeFrameIndex(now);
    this.lastDrawnIndex = idx;
    this.renderer.render(this.asset, idx, {
      light: this.isLight(),
      appear,
      dissolve,
      opacity: 1,
      timeSec: Math.max(0, (now - this.startTs) / 1000),
    });
  }

  private readVisualOpacity(): number {
    try {
      const v = Number(window.getComputedStyle(this.canvas).opacity);
      if (Number.isFinite(v)) return Math.max(0, Math.min(1, v));
    } catch {
      // Fallback
    }
    return this.composing ? 0.35 : 1;
  }

  private cancelTimersAndAnim(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.fallbackTimer !== null) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    if (this.anim !== null) {
      const a = this.anim;
      this.anim = null;
      a.onfinish = null;
      a.oncancel = null;
      a.cancel();
    }
  }

  private sleepLayer(): void {
    this.canvas.style.transition = 'none';
    this.canvas.style.transform = '';
    this.canvas.style.opacity = '0';
    this.canvas.style.willChange = 'auto';
    this.layer.style.display = 'none';
    this.renderer?.clear();
    this.renderer?.releaseBackingStore();
  }
}
