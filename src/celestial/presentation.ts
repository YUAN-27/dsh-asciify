import type { MachineOutput } from '../core/types.ts';

/** 对话退场消散时长：紧凑干脆（约旧版一半），避免在流式输出期间长驻主线程 */
const DISSOLVE_MS = 520;
/** 主线程卡顿护盾阈值：若宿主 React 阻塞导致连续掉帧，自动让出主线程交由 GPU 合成线程 WAAPI 丝滑收尾 */
const JANK_SINGLE_MS = 64;
const JANK_PAIR_MS = 40;

/**
 * 双轨零拷贝退场呈现控制器：
 * 1. 零显存拷贝、零额外 Shader、零粒子回读（彻底消灭 copyTexImage2D 与 36000 点随机采样）；
 * 2. 合成线程轨（WAAPI transform + opacity）：完全脱离主线程，在 Electron/React 高压提交时仍保持 60/120Hz 漂移淡出；
 * 3. 原位 ASCII 字符消散轨：借助 GlobePass 已有 scissor 边界按单元格逐粒退化字符（%->#->*->:->.），
 *    并在检测到主线程被宿主阻塞时主动让出 rAF，由已在运行的 GPU 合成轨零顿挫完成退场。
 */
export class ScenePresentation {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private frame: number | null = null;
  private anim: Animation | null = null;
  private fallbackTimer: number | null = null;
  private visible = false;
  private lastOpacity = 0;
  private onFinish: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.canvas = canvas;
    this.gl = gl;
  }

  get active(): boolean {
    return this.frame !== null || this.anim !== null || this.fallbackTimer !== null;
  }

  update(
    output: MachineOutput,
    reduced: boolean,
    renderDissolve: (progress: number) => void,
    onDone?: () => void
  ): void {
    const leaving = !reduced && !output.visible && output.matchedRule === 2;
    if (leaving && this.active) return;

    const wasVisible = this.visible;
    // 只有从可见态进入对话时才需要读取过渡中的透明度，避免聚焦、切会话时强制刷新样式。
    const fromOpacity = leaving && wasVisible ? this.readVisualOpacity() : 0;
    this.cancel(false);
    this.visible = output.visible;

    if (!(leaving && wasVisible && fromOpacity > 0.01)) {
      this.canvas.style.transform = '';
      this.canvas.style.opacity = String(output.opacityFactor);
      this.lastOpacity = output.opacityFactor;
      if (!wasVisible && output.visible && !reduced && typeof this.canvas.animate === 'function') {
        // display:none -> 显示恢复时用合成线程 WAAPI 淡入，避免 CSS transition 跳过
        this.canvas.style.transition = 'none';
        this.canvas.animate([{ opacity: 0 }, { opacity: output.opacityFactor }], {
          duration: 280,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        });
      } else {
        this.canvas.style.transition =
          !reduced && output.visible ? 'opacity 280ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
      }
      if (!output.visible) {
        this.gl.clear(this.gl.COLOR_BUFFER_BIT);
        onDone?.();
      }
      return;
    }

    // 进入双轨零拷贝消散：取消旧 CSS 过渡，锁定当前真实不透明度，防止 composing(0.35) -> 1.0 闪亮
    this.canvas.style.transition = 'none';
    this.canvas.style.opacity = String(fromOpacity);
    this.onFinish = onDone ?? null;

    const finish = () => {
      this.cancel(true);
    };

    // 轨道 A：纯 GPU 合成线程 WAAPI（transform + opacity），前 62% 保留字符亮度以展现 ASCII 颗粒消散，后段收尾归零
    if (typeof this.canvas.animate === 'function') {
      const anim = this.canvas.animate(
        [
          { opacity: fromOpacity, transform: 'translate3d(0px, 0px, 0px) scale(1)' },
          { opacity: fromOpacity * 0.92, transform: 'translate3d(7px, -9px, 0px) scale(1.009)', offset: 0.62 },
          { opacity: 0, transform: 'translate3d(14px, -18px, 0px) scale(1.018)' },
        ],
        {
          duration: DISSOLVE_MS,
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
      this.fallbackTimer = window.setTimeout(finish, DISSOLVE_MS);
    }

    // 轨道 B：原位零拷贝 ASCII 字符消散（与 WAAPI 同步相位；若宿主提交瞬间主线程严重拥堵则直接让出 CPU）
    const launchTs = performance.now();
    let firstTs = 0;
    let prevTs = 0;
    let slowStreak = 0;

    const tick = (now: number) => {
      this.frame = null;
      if (this.gl.isContextLost() || !this.canvas.isConnected) {
        finish();
        return;
      }

      if (firstTs === 0) {
        const startLag = now - launchTs;
        if (this.anim && startLag > 120) {
          // 宿主发送消息瞬间主线程已严重阻塞：零 WebGL 重绘，全权交由已启动的 GPU 合成线程 WAAPI 丝滑退场
          return;
        }
        firstTs = now;
        prevTs = now;
      } else {
        const dt = now - prevTs;
        prevTs = now;
        if (dt > JANK_SINGLE_MS) {
          // 宿主主线程出现大阻塞：立即停掉 rAF 让出 CPU，由 GPU 合成线程 WAAPI 无缝漂移淡出收尾
          return;
        }
        if (dt > JANK_PAIR_MS) {
          if (++slowStreak >= 2) return;
        } else {
          slowStreak = 0;
        }
      }

      const elapsed = Math.max(0, now - launchTs);
      const raw = Math.min(1, elapsed / DISSOLVE_MS);
      if (raw >= 1) {
        // 交由 WAAPI onfinish 统一收尾（若无 WAAPI 则直接结束）
        if (!this.anim) finish();
        return;
      }

      // 匀速推进字符解离波，让前中后段 ASCII 颗粒消散节奏清晰舒展
      renderDissolve(raw);
      this.frame = requestAnimationFrame(tick);
    };

    this.frame = requestAnimationFrame(tick);
  }

  private readVisualOpacity(): number {
    try {
      const computed = window.getComputedStyle(this.canvas).opacity;
      const val = Number(computed);
      if (Number.isFinite(val)) return Math.max(0, Math.min(1, val));
    } catch {
      // Fallback to last tracked opacity when detached.
    }
    return this.lastOpacity;
  }

  private cancel(notify: boolean): void {
    const cb = this.onFinish;
    this.onFinish = null;
    const wasActive = this.active;

    if (this.frame !== null) {
      cancelAnimationFrame(this.frame);
      this.frame = null;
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
    if (wasActive) {
      this.canvas.style.transition = 'none';
      this.canvas.style.transform = '';
      this.canvas.style.opacity = '0';
      this.lastOpacity = 0;
      this.gl.clear(this.gl.COLOR_BUFFER_BIT);
    }
    if (notify) cb?.();
  }

  dispose(): void {
    this.cancel(false);
  }
}
