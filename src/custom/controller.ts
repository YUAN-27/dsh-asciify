import { CustomAsciiRenderer } from './renderer.ts';
import type { BakedCustomAsset } from './types.ts';

const NATIVE_APPEAR_MS = 480;
const NATIVE_DISSOLVE_MS = 520;
const GATHER_APPEAR_MS = 820;
const GATHER_DISSOLVE_MS = 920;
const STAR_LEAVE_MS = 300;
const JANK_SINGLE_MS = 64;
const JANK_PAIR_MS = 40;

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(0.0001, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export type CustomStagePhase =
  | 'sleep'
  | 'idle-starfield'
  | 'appearing'
  | 'playing'
  | 'dissolving'
  | 'leaving-chat';

/**
 * 自定义动画完整生命周期控制器：
 * - 支持默认零散星空背景（20FPS 极低开销呼吸闪烁，可一键关闭）
 * - 支持原生涌现/消散（默认）与可选「星尘汇聚 / 由外向内散回星空」动效
 * - 进入活跃对话或关闭星空且静默时，彻底进入 sleep（0 rAF、display:none、1×1 零显存）
 */
export class CustomStageController {
  private readonly layer: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly isLight: () => boolean;
  private readonly isReducedMotion: () => boolean;
  private readonly onActivityChange?: (active: boolean) => void;

  private renderer: CustomAsciiRenderer | null = null;
  private asset: BakedCustomAsset | null = null;
  private phase: CustomStagePhase = 'sleep';
  private emptyVisible = false;
  private composing = false;
  private rafId: number | null = null;
  private anim: Animation | null = null;
  private fallbackTimer: number | null = null;
  private bootTs = performance.now();
  private startTs = 0;
  private phaseStartTs = 0;
  private lastDrawTs = 0;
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
    return this.phase !== 'sleep';
  }

  get starfieldEnabled(): boolean {
    return this.asset?.config.starfieldBg ?? true;
  }

  get starGatherEnabled(): boolean {
    return Boolean(this.starfieldEnabled && (this.asset?.config.starGatherEffect ?? false));
  }

  getAsset(): BakedCustomAsset | null {
    return this.asset;
  }

  setAsset(asset: BakedCustomAsset | null): void {
    this.asset = asset;
    if (!asset) {
      if (this.emptyVisible && this.starfieldEnabled) {
        this.enterIdleStarfield(false);
      } else {
        this.stopImmediate();
      }
      return;
    }

    const singleMs = Math.max(800, asset.durationMs);
    const desired = singleMs <= 2400 ? singleMs * 2 : singleMs;
    this.targetPlayMs = Math.max(3400, Math.min(6200, desired));
    this.lastDrawnIndex = -1;

    if (this.phase === 'playing') {
      this.renderSubjectFrame(1, 0, performance.now());
    } else if (this.emptyVisible && (this.phase === 'sleep' || this.phase === 'idle-starfield')) {
      if (this.starfieldEnabled) {
        this.enterIdleStarfield(false);
      } else {
        this.stopImmediate();
      }
    }
  }

  /** 控制空态舞台可见性：进入空态按需唤醒零散星空，离开进入对话则零卡顿退场并回收显存 */
  setEmptyVisible(visible: boolean, sameSession = true): void {
    if (this.disposed) return;
    if (visible === this.emptyVisible) return;
    this.emptyVisible = visible;

    if (visible) {
      if (this.phase === 'leaving-chat') {
        this.cancelTimersAndAnim();
      }
      if (this.starfieldEnabled) {
        this.enterIdleStarfield(true);
      } else {
        this.stopImmediate();
      }
      return;
    }

    // 离开空态进入对话或切换会话
    if (!sameSession) {
      this.stopImmediate();
      return;
    }
    this.leaveToChat();
  }

  syncSize(width?: number, height?: number): void {
    if (this.phase === 'sleep' || this.phase === 'leaving-chat') return;
    if (this.renderer?.syncSize(width, height)) {
      const now = performance.now();
      if (this.phase === 'idle-starfield') {
        this.renderStarfieldOnly(now);
      } else if (this.asset && (this.phase === 'appearing' || this.phase === 'playing')) {
        this.renderSubjectFrame(this.phase === 'appearing' ? 0.5 : 1, 0, now);
      }
    }
  }

  setComposing(composing: boolean): void {
    this.composing = composing;
    if ((this.phase === 'playing' || this.phase === 'idle-starfield') && !this.anim) {
      this.canvas.style.transition = 'opacity 260ms ease';
      this.canvas.style.opacity = composing ? '0.35' : '1';
    }
  }

  refreshTheme(): void {
    const now = performance.now();
    if (this.phase === 'idle-starfield') {
      this.renderStarfieldOnly(now);
    } else if (this.phase === 'playing' && this.asset) {
      this.renderSubjectFrame(1, 0, now);
    }
  }

  /** 点击空态空白：静默/星空态则召唤动画，播放中则提前丝滑收起 */
  toggleSummon(): boolean {
    if (this.disposed || !this.asset || !this.emptyVisible) return false;
    if (this.phase === 'sleep' || this.phase === 'idle-starfield' || this.phase === 'dissolving') {
      this.summon();
      return true;
    }
    if (this.phase === 'appearing' || this.phase === 'playing') {
      this.dismissToIdle();
      return true;
    }
    return false;
  }

  /** 召唤自定义动画出现（原生涌现或星尘汇聚） */
  summon(): void {
    if (this.disposed || !this.asset) return;
    this.cancelTimersAndAnim();
    if (!this.ensureRenderer()) return;

    this.layer.style.display = '';
    this.canvas.style.willChange = 'transform, opacity';
    this.canvas.style.transform = '';
    this.renderer!.syncSize();
    this.onActivityChange?.(true);

    const targetOpacity = this.composing ? 0.35 : 1;
    const now = performance.now();
    this.startTs = now;
    this.phaseStartTs = now;
    this.lastDrawTs = now;
    this.lastDrawnIndex = -1;

    if (this.isReducedMotion()) {
      this.phase = 'playing';
      this.canvas.style.transition = 'none';
      this.canvas.style.opacity = String(targetOpacity);
      this.renderSubjectFrame(1, 0, now);
      return;
    }

    this.phase = 'appearing';
    this.canvas.style.transition = 'none';
    this.canvas.style.opacity = String(targetOpacity);

    const useGather = this.starGatherEnabled;
    const starAlreadyVisible = this.starfieldEnabled;

    // 原生无星空模式：叠加 GPU 合成线程柔和上浮定格；有星空或星尘汇聚模式则不平移整个星空画布
    if (!useGather && !starAlreadyVisible && typeof this.canvas.animate === 'function') {
      const anim = this.canvas.animate(
        [
          { opacity: 0, transform: 'translate3d(0px, 12px, 0px) scale(0.972)' },
          { opacity: targetOpacity, transform: 'translate3d(0px, 0px, 0px) scale(1)' },
        ],
        {
          duration: NATIVE_APPEAR_MS,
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

  /** 动画播完或再次点击时收起：回归零散星空（若开启）或彻底休眠归零（若关闭星空） */
  dismissToIdle(): void {
    if (this.disposed || this.phase === 'sleep' || this.phase === 'idle-starfield' || this.phase === 'dissolving') {
      return;
    }

    const fromOpacity = this.readVisualOpacity();
    this.cancelTimersAndAnim();

    if (this.isReducedMotion() || !this.asset || !this.renderer || fromOpacity <= 0.01) {
      if (this.emptyVisible && this.starfieldEnabled) {
        this.enterIdleStarfield(false);
      } else {
        this.stopImmediate();
      }
      return;
    }

    this.phase = 'dissolving';
    const useGather = this.starGatherEnabled;
    const keepStarfield = this.emptyVisible && this.starfieldEnabled;
    const duration = useGather ? GATHER_DISSOLVE_MS : NATIVE_DISSOLVE_MS;
    const freezeFrameIdx = this.computeFrameIndex(performance.now());
    const launchTs = performance.now();

    const finish = () => {
      this.cancelTimersAndAnim();
      if (this.emptyVisible && this.starfieldEnabled) {
        this.enterIdleStarfield(false);
      } else {
        this.stopImmediate();
      }
    };

    // 无星空背景时，叠加 GPU 合成线程漂移淡出；开启星空时保持画布静止让主体原位/散回星空无缝衔接
    if (!keepStarfield && typeof this.canvas.animate === 'function') {
      this.canvas.style.transition = 'none';
      this.canvas.style.opacity = String(fromOpacity);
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
    }

    const tickDissolve = (now: number) => {
      this.rafId = null;
      if (this.disposed || this.phase !== 'dissolving' || !this.asset || !this.renderer) return;
      const raw = Math.min(1, Math.max(0, (now - launchTs) / duration));
      if (raw >= 1) {
        if (!this.anim) finish();
        return;
      }
      // 汇聚模式消失时：外圈散出后背景星空从纯黑温柔恢复（0 -> 1）；原生模式亦同步从纯黑柔和复现
      const starRecovery = keepStarfield
        ? smoothstep01(useGather ? 0.30 : 0.16, 1.0, raw)
        : 0;
      this.renderer.render(this.asset, freezeFrameIdx, {
        light: this.isLight(),
        appear: 1,
        dissolve: raw,
        opacity: 1,
        timeSec: (now - this.bootTs) / 1000,
        starfieldOpacity: starRecovery,
        starGatherMode: useGather,
        showSubject: true,
      });
      this.rafId = requestAnimationFrame(tickDissolve);
    };

    this.rafId = requestAnimationFrame(tickDissolve);
  }

  /** 兼容旧调用：发送消息离开空态时的极速零卡顿退场 + 彻底释放 1×1 显存 */
  dismiss(fast = false): void {
    if (fast) {
      this.leaveToChat();
    } else {
      this.dismissToIdle();
    }
  }

  private leaveToChat(): void {
    if (this.disposed || this.phase === 'sleep' || this.phase === 'leaving-chat') return;
    const fromOpacity = this.readVisualOpacity();
    const hadSubject = this.phase === 'appearing' || this.phase === 'playing' || this.phase === 'dissolving';
    this.cancelTimersAndAnim();

    if (this.isReducedMotion() || !this.renderer || fromOpacity <= 0.01) {
      this.stopImmediate();
      return;
    }

    this.phase = 'leaving-chat';
    const duration = hadSubject ? 440 : STAR_LEAVE_MS;
    const useGather = hadSubject && this.starGatherEnabled;
    const freezeFrameIdx = hadSubject && this.asset ? this.computeFrameIndex(performance.now()) : 0;
    this.canvas.style.transition = 'none';
    this.canvas.style.opacity = String(fromOpacity);

    const finish = () => {
      this.stopImmediate();
    };

    // 轨道 A：纯 GPU 合成线程 WAAPI（React 阻塞时仍 60/120Hz 丝滑退场）
    if (typeof this.canvas.animate === 'function') {
      const anim = this.canvas.animate(
        hadSubject
          ? [
              { opacity: fromOpacity, transform: 'translate3d(0px, 0px, 0px) scale(1)' },
              { opacity: fromOpacity * 0.88, transform: 'translate3d(6px, -8px, 0px) scale(1.008)', offset: 0.58 },
              { opacity: 0, transform: 'translate3d(12px, -16px, 0px) scale(1.018)' },
            ]
          : [{ opacity: fromOpacity }, { opacity: 0 }],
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

    // 若仅是静默星空，完全交给 WAAPI 零 rAF 淡出，0 WebGL 调用！
    if (!hadSubject || !this.asset) return;

    // 轨道 B：主体零拷贝粒化/星尘扩散 + 主线程卡顿护盾
    const launchTs = performance.now();
    let firstTs = 0;
    let prevTs = 0;
    let slowStreak = 0;

    const tickLeave = (now: number) => {
      this.rafId = null;
      if (this.disposed || this.phase !== 'leaving-chat' || !this.asset || !this.renderer) return;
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
        timeSec: (now - this.bootTs) / 1000,
        starfieldOpacity: 0,
        starGatherMode: useGather,
        showSubject: true,
      });
      this.rafId = requestAnimationFrame(tickLeave);
    };

    this.rafId = requestAnimationFrame(tickLeave);
  }

  /** 进入静默零散星空态（20FPS 柔和闪烁，极低开销） */
  private enterIdleStarfield(fadeIn: boolean): void {
    if (this.disposed) return;
    this.cancelTimersAndAnim();
    if (!this.ensureRenderer()) return;

    const wasSleeping = this.phase === 'sleep';
    this.phase = 'idle-starfield';
    this.layer.style.display = '';
    this.canvas.style.willChange = 'opacity';
    this.canvas.style.transform = '';
    this.renderer!.syncSize();

    const targetOpacity = this.composing ? 0.35 : 1;
    this.canvas.style.transition = 'none';
    this.canvas.style.opacity = String(targetOpacity);
    if (fadeIn && wasSleeping && !this.isReducedMotion() && typeof this.canvas.animate === 'function') {
      this.canvas.animate([{ opacity: 0 }, { opacity: targetOpacity }], {
        duration: 280,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      });
    }

    const now = performance.now();
    this.lastDrawTs = now;
    this.renderStarfieldOnly(now);
    if (wasSleeping) this.onActivityChange?.(true);

    if (!this.isReducedMotion()) {
      this.rafId = requestAnimationFrame(this.tickIdleStarfield);
    }
  }

  stopImmediate(): void {
    this.cancelTimersAndAnim();
    const wasActive = this.phase !== 'sleep';
    this.phase = 'sleep';
    this.sleepLayer();
    if (wasActive) {
      this.onActivityChange?.(false);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.cancelTimersAndAnim();
    this.phase = 'sleep';
    this.renderer?.dispose();
    this.renderer = null;
  }

  private ensureRenderer(): boolean {
    if (this.renderer) return true;
    try {
      this.renderer = new CustomAsciiRenderer(this.canvas);
      return true;
    } catch (err) {
      console.warn('[dsh-asciify] Custom WebGL2 init failed:', err);
      return false;
    }
  }

  private readonly tickIdleStarfield = (now: number): void => {
    this.rafId = null;
    if (this.disposed || this.phase !== 'idle-starfield' || !this.renderer) return;
    // 星空顶温和限频（正常 24FPS 如丝般缓动 / 打字 12FPS 极省电），单帧 < 0.1ms
    const minGap = this.composing ? 84 : 42;
    if (now - this.lastDrawTs >= minGap) {
      this.lastDrawTs = now;
      this.renderStarfieldOnly(now);
    }
    this.rafId = requestAnimationFrame(this.tickIdleStarfield);
  };

  private readonly tickActive = (now: number): void => {
    this.rafId = null;
    if (this.disposed || !this.asset || !this.renderer) return;
    if (this.phase !== 'appearing' && this.phase !== 'playing') return;

    const useGather = this.starGatherEnabled;
    const appearDur = useGather ? GATHER_APPEAR_MS : NATIVE_APPEAR_MS;
    const elapsedTotal = now - this.startTs;

    if (this.phase === 'appearing') {
      const p = Math.min(1, Math.max(0, (now - this.phaseStartTs) / appearDur));
      const appearVal = useGather ? p : 1 - Math.pow(1 - p, 2);
      this.renderSubjectFrame(appearVal, 0, now);
      if (p >= 1) {
        this.phase = 'playing';
        this.phaseStartTs = now;
      }
      this.rafId = requestAnimationFrame(this.tickActive);
      return;
    }

    if (elapsedTotal >= appearDur + this.targetPlayMs) {
      this.dismissToIdle();
      return;
    }

    const nextIdx = this.computeFrameIndex(now);
    const minGap = this.composing ? 90 : 0;
    // 播放期背后星空已隐入纯黑，仅在视频帧切换时渲染，零多余重绘！
    if (nextIdx !== this.lastDrawnIndex && now - this.lastDrawTs >= minGap) {
      this.lastDrawnIndex = nextIdx;
      this.lastDrawTs = now;
      this.renderSubjectFrame(1, 0, now);
    }

    this.rafId = requestAnimationFrame(this.tickActive);
  };

  private computeFrameIndex(now: number): number {
    if (!this.asset || this.asset.frameCount <= 1) return 0;
    const elapsedSec = Math.max(0, (now - this.startTs) / 1000);
    return Math.floor(elapsedSec * this.asset.fps) % this.asset.frameCount;
  }

  private renderStarfieldOnly(now: number): void {
    if (!this.renderer) return;
    this.renderer.render(null, 0, {
      light: this.isLight(),
      appear: 1,
      dissolve: 0,
      opacity: 1,
      timeSec: (now - this.bootTs) / 1000,
      starfieldOpacity: 1,
      starGatherMode: false,
      showSubject: false,
    });
  }

  private renderSubjectFrame(appear: number, dissolve: number, now: number): void {
    if (!this.asset || !this.renderer) return;
    const idx = this.computeFrameIndex(now);
    this.lastDrawnIndex = idx;
    const useGather = this.starGatherEnabled;
    // 汇聚/出现时背景星空顺滑退入纯黑（1 -> 0），播放期保持绝对纯净黑底零干扰
    const starOp =
      this.starfieldEnabled && appear < 0.999
        ? 1 - smoothstep01(useGather ? 0.04 : 0.0, useGather ? 0.68 : 0.78, appear)
        : 0;
    this.renderer.render(this.asset, idx, {
      light: this.isLight(),
      appear,
      dissolve,
      opacity: 1,
      timeSec: (now - this.bootTs) / 1000,
      starfieldOpacity: starOp,
      starGatherMode: useGather,
      showSubject: true,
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
