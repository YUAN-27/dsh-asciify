import React from 'react';
import type { ChangeEvent } from 'react';
import { CelestialCamera, hitTestCelestial } from '../celestial/camera.ts';
import { CelestialRenderer } from '../celestial/renderer.ts';
import { ZeroStateMachine } from '../state/machine.ts';
import type { MachineOutput } from '../core/types.ts';

const PACKAGE_NAME = 'dsh-asciify';
const LOCALE_NS = 'dshAsciify';
const PREF_KEY = 'dsh-asciify.enabled';
const PATROL_KEY = 'dsh-asciify.patrol-phase';
const STYLE_ID = 'dsh-asciify-style';

function readPatrolPhase(): number | undefined {
  try {
    const raw = window.sessionStorage.getItem(PATROL_KEY);
    if (raw === null) return undefined;
    const v = Number(raw);
    return Number.isFinite(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

function writePatrolPhase(phase: number): void {
  try {
    window.sessionStorage.setItem(PATROL_KEY, phase.toFixed(5));
  } catch {
    // Ignore storage denial in embedded views.
  }
}

const DSH_MAP_URLS: readonly [string, string, string] = [
  '/dsh-asciify/assets/land_ocean_ice_2048.jpg',
  '/dsh-asciify/assets/cloud_combined_2048.jpg',
  '/dsh-asciify/assets/lroc_color_2k.jpg',
];

const PLUGIN_CSS = `
[data-conversation-region="chat"][data-dsh-asciify] canvas[data-home-whale] {
  display: none !important;
  visibility: hidden !important;
}
.dsh-asciify-layer {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  z-index: 0;
  contain: strict;
}
.dsh-asciify-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  pointer-events: none;
  opacity: 0;
  will-change: transform, opacity;
}
.dsh-asciify-settings {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 13px;
}
`;

const h = React.createElement;

function readEnabled(): boolean {
  try {
    return window.localStorage.getItem(PREF_KEY) !== '0';
  } catch {
    return true;
  }
}

function writeEnabled(next: boolean): void {
  try {
    window.localStorage.setItem(PREF_KEY, next ? '1' : '0');
  } catch {
    // Ignore storage denial in sandboxed views.
  }
}

function isDarkTheme(): boolean {
  const body = document.body;
  const root = document.documentElement;
  if (body?.hasAttribute('data-ds-dark-theme') || root?.hasAttribute('data-ds-dark-theme')) {
    return true;
  }
  const attr = body?.getAttribute('data-theme') || root?.getAttribute('data-theme');
  if (attr === 'dark') return true;
  if (attr === 'light') return false;
  return Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
}

/**
 * 独立于 React 渲染周期的空态天体宿主控制器：
 * - 单一 <canvas> 挂载到当前 [data-conversation-region="chat"]
 * - 发消息时停止 rAF 并淡出最后一帧，切会话时立即隐藏
 * - 点击空态背景区域触发地球 ↔ 轨道 ↔ 月球平滑穿梭
 */
class AsciifyHostController {
  private host: HTMLElement | null = null;
  private layer: HTMLDivElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private renderer: CelestialRenderer | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private themeObserver: MutationObserver | null = null;
  private reducedMq: MediaQueryList | null = null;

  private readonly camera = new CelestialCamera('earth-ambient', readPatrolPhase());
  private readonly machine = new ZeroStateMachine({ resumeDelayMs: 120 });

  private enabled = readEnabled();
  private sessionKey = 'default';
  private heroVisible = false;
  private composing = false;
  private rafId: number | null = null;
  private lastTs = 0;
  private lastDrawTs = 0;
  private patrolSaveCounter = 0;
  private latestOutput: MachineOutput | null = null;
  private disposed = false;

  constructor() {
    this.reducedMq = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
    this.machine.subscribe((out) => this.applyMachineOutput(out));

    document.addEventListener('visibilitychange', this.onEnvChange);
    this.reducedMq?.addEventListener('change', this.onEnvChange);

    this.themeObserver = new MutationObserver(() => {
      if (this.latestOutput?.visible) this.renderSingleFrame();
    });
    this.themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-ds-dark-theme', 'data-theme', 'class'],
    });
    if (document.body) {
      this.themeObserver.observe(document.body, {
        attributes: true,
        attributeFilter: ['data-ds-dark-theme', 'data-theme', 'class'],
      });
    }
  }

  private readonly onEnvChange = (): void => {
    this.syncMachine();
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (!this.host || !this.heroVisible || !this.enabled || !this.latestOutput?.visible) return;
    const rect = this.host.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    this.camera.setPointer((x / Math.max(1, rect.width)) * 2 - 1, (y / Math.max(1, rect.height)) * 2 - 1);
    const snap = this.camera.getSnapshot();
    if (this.renderer) {
      if (snap.targetView === 'orbit' && !snap.isSettling) {
        this.renderer.setHoveredBody(hitTestCelestial(snap, rect.width, rect.height, x, y));
      } else {
        this.renderer.setHoveredBody('space');
      }
    }
  };

  private readonly onFocusIn = (e: FocusEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-conversation-region="composer"], textarea, [contenteditable="true"]')) {
      if (!this.composing) {
        this.composing = true;
        this.syncMachine();
      }
    }
  };

  private readonly onFocusOut = (e: FocusEvent): void => {
    if (!this.composing) return;
    const next = e.relatedTarget as HTMLElement | null;
    if (!next?.closest('[data-conversation-region="composer"], textarea, [contenteditable="true"]')) {
      this.composing = false;
      this.syncMachine();
    }
  };

  private readonly onHostClick = (e: MouseEvent): void => {
    if (!this.host || !this.latestOutput?.visible) return;
    if (e.button !== 0 || e.defaultPrevented) return;
    // 拖动划词不误触缩放
    const sel = window.getSelection?.()?.toString().trim();
    if (sel) return;

    const target = e.target as HTMLElement | null;
    // 仅跳过真正的可交互控件（注意：DSH 空态外层本身带 data-slot，绝对不能过滤 [data-slot]！）
    if (
      target?.closest(
        'button, a, input, textarea, select, label, [role="button"], [role="textbox"], [role="combobox"], [role="option"], [role="menuitem"], [contenteditable="true"], form'
      )
    ) {
      return;
    }

    const rect = this.host.getBoundingClientRect();
    const prev = this.camera.getView();
    const next = this.camera.handleClick(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
    if (next !== prev) {
      writePatrolPhase(this.camera.getPatrolPhase());
      if (this.latestOutput.directive === 'static-first') {
        this.camera.snap();
        this.renderSingleFrame();
      }
    }
  };

  setEnabled(next: boolean): void {
    this.enabled = next;
    writeEnabled(next);
    this.syncMachine();
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  resetView(): void {
    this.camera.setView('earth-ambient');
    if (this.latestOutput?.directive === 'static-first') {
      this.camera.snap();
      this.renderSingleFrame();
    }
  }

  show(host: HTMLElement, sessionKey: string): void {
    if (this.disposed) return;
    if (this.host !== host) {
      this.unmountCanvas();
      this.mountCanvas(host);
    }
    this.sessionKey = host.dataset.conversationSession || sessionKey || 'empty';
    this.heroVisible = true;
    this.syncMachine();
  }

  hide(host: HTMLElement): void {
    if (this.host !== host) return;
    this.heroVisible = false;
    this.syncMachine();
  }

  private mountCanvas(host: HTMLElement): void {
    this.host = host;
    const computed = window.getComputedStyle(host);
    if (computed.position === 'static') {
      host.style.position = 'relative';
    }

    const layer = document.createElement('div');
    layer.className = 'dsh-asciify-layer';
    layer.setAttribute('aria-hidden', 'true');

    const canvas = document.createElement('canvas');
    canvas.className = 'dsh-asciify-canvas';
    layer.appendChild(canvas);
    host.prepend(layer);

    this.layer = layer;
    this.canvas = canvas;

    try {
      this.renderer = new CelestialRenderer(
        canvas,
        () => {
          host.toggleAttribute('data-dsh-asciify', Boolean(this.latestOutput?.visible));
          this.renderSingleFrame();
          if (this.latestOutput?.shouldAnimate) this.startLoop();
        },
        DSH_MAP_URLS
      );
    } catch (err) {
      console.warn('[dsh-asciify] WebGL2 init failed:', err);
      this.unmountCanvas();
      return;
    }

    this.resizeObserver = new ResizeObserver((entries) => {
      // DSH 切换布局时重设画布尺寸会清空正在淡出的最后一帧；使用 contentRect 避免额外强制回流
      if (!this.latestOutput?.visible || host.dataset.contentPhase === 'active') return;
      const box = entries[0]?.contentRect;
      if (this.renderer?.syncSize(box?.width, box?.height)) {
        this.renderSingleFrame();
      }
    });
    this.resizeObserver.observe(canvas);

    host.addEventListener('pointermove', this.onPointerMove, { passive: true });
    host.addEventListener('click', this.onHostClick);
    host.addEventListener('focusin', this.onFocusIn);
    host.addEventListener('focusout', this.onFocusOut);
  }

  private unmountCanvas(): void {
    this.stopLoop();
    if (this.host) {
      this.host.removeAttribute('data-dsh-asciify');
      this.host.removeEventListener('pointermove', this.onPointerMove);
      this.host.removeEventListener('click', this.onHostClick);
      this.host.removeEventListener('focusin', this.onFocusIn);
      this.host.removeEventListener('focusout', this.onFocusOut);
    }
    this.composing = false;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.renderer?.dispose();
    this.renderer = null;
    this.layer?.remove();
    this.layer = null;
    this.canvas = null;
    this.host = null;
  }

  private syncMachine(): void {
    // hero 插槽退出时，同会话的 chat 容器仍然挂载。
    const session = this.host?.dataset.conversationSession;
    this.machine.update({
      enabled: this.enabled,
      mounted: Boolean(this.host?.isConnected),
      pageVisible: document.visibilityState === 'visible',
      sessionConfirmed: !session || session === this.sessionKey,
      sessionKey: this.sessionKey,
      reducedMotion: Boolean(this.reducedMq?.matches),
      businessState: this.heroVisible ? (this.composing ? 'composing' : 'idle-zero') : 'reading',
    });
  }

  private applyMachineOutput(output: MachineOutput): void {
    this.latestOutput = output;
    if (!this.canvas || !this.layer) return;
    if (!output.shouldAnimate) this.stopLoop();

    // 唤醒空态时立即恢复图层与画布尺寸，确保首帧渲染与平滑淡入无闪烁
    if (output.visible) {
      if (this.layer.style.display === 'none') {
        this.layer.style.display = '';
      }
      this.canvas.style.willChange = 'transform, opacity';
      this.renderer?.syncSize();
    }

    // 启用且挂载 WebGL2 后即接管原生鲸鱼，避免贴图首帧加载或消散期间原生鲸鱼闪现
    const keepWhaleHidden = () =>
      Boolean(this.renderer && (this.latestOutput?.visible || this.renderer.isPresenting));
    const syncLayerRest = () => {
      const active = keepWhaleHidden();
      this.host?.toggleAttribute('data-dsh-asciify', active);
      if (!active && this.layer && this.canvas) {
        // 退场彻底结束后移出合成树并收缩 Swapchain 为 1×1，对话期间零显存/零合成开销
        this.layer.style.display = 'none';
        this.canvas.style.willChange = 'auto';
        this.renderer?.releaseBackingStore();
      }
    };

    if (output.visible && this.renderer) {
      this.host?.setAttribute('data-dsh-asciify', '');
    }

    this.renderer?.present(
      output,
      this.camera.getSnapshot(),
      Boolean(this.reducedMq?.matches),
      !isDarkTheme(),
      syncLayerRest
    );
    syncLayerRest();

    if (!output.visible) return;

    if (output.directive === 'static-first') {
      this.camera.snap();
      this.renderSingleFrame();
      return;
    }

    this.startLoop();
  }

  private renderSingleFrame(): void {
    if (!this.renderer?.ready || !this.latestOutput?.visible) return;
    this.renderer.render(this.camera.getSnapshot(), {
      bgHex: isDarkTheme() ? '#080808' : '#f4f4f4',
      quietStrength: 1.0,
      activeStrength: 1.0,
      stateOpacityFactor: 1,
      reducedMotion: this.latestOutput.directive === 'static-first',
      showOrbitGuide: false,
    });
  }

  private readonly tick = (now: number): void => {
    this.rafId = null;
    if (!this.latestOutput?.shouldAnimate || !this.latestOutput.visible || !this.renderer?.ready) {
      return;
    }

    // 用户专注打字（composing）且不在缩放转场时，背景自动降频至 ~30FPS，把 50% GPU/主线程让给输入响应
    if (this.composing && !this.camera.getSnapshot().isSettling && now - this.lastDrawTs < 32) {
      this.rafId = window.requestAnimationFrame(this.tick);
      return;
    }

    if (this.lastTs === 0) this.lastTs = now;
    const dt = Math.min(0.05, Math.max(0, (now - this.lastTs) / 1000));
    this.lastTs = now;
    this.lastDrawTs = now;

    const snap = this.camera.step(dt * this.latestOutput.speedFactor);
    if (snap.targetView === 'orbit' && ++this.patrolSaveCounter >= 30) {
      this.patrolSaveCounter = 0;
      writePatrolPhase(snap.patrolPhase);
    }
    this.renderer.render(snap, {
      bgHex: isDarkTheme() ? '#080808' : '#f4f4f4',
      quietStrength: 1.0,
      activeStrength: 1.0,
      stateOpacityFactor: 1,
      reducedMotion: false,
      showOrbitGuide: false,
    });

    this.rafId = window.requestAnimationFrame(this.tick);
  };

  private startLoop(): void {
    if (this.rafId !== null || !this.renderer?.ready) return;
    this.lastTs = 0;
    this.lastDrawTs = 0;
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.lastTs = 0;
  }

  dispose(): void {
    this.disposed = true;
    document.removeEventListener('visibilitychange', this.onEnvChange);
    this.reducedMq?.removeEventListener('change', this.onEnvChange);
    this.themeObserver?.disconnect();
    this.themeObserver = null;
    this.unmountCanvas();
    this.machine.dispose();
  }
}

export const inject = ['slots', 'locale'];

export function apply(cordis: {
  effect: (fn: () => void | (() => void)) => void;
  locale?: {
    register: (ns: string, dict: Record<string, Record<string, string>>) => () => void;
  };
  slots: {
    inject: (name: string, fn: () => () => void) => () => void;
    register: (opts: Record<string, unknown>, comp: unknown) => () => void;
  };
}): void {
  const controller = new AsciifyHostController();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((fn) => fn());

  if (cordis.locale?.register) {
    cordis.effect(() =>
      cordis.locale!.register(LOCALE_NS, {
        zh: {
          enabled: '启用地球/月球 ASCII 空态',
          reset: '重置视角',
        },
        en: {
          enabled: 'Enable ASCII Earth/Moon zero-state',
          reset: 'Reset view',
        },
      })
    );
  }

  cordis.effect(() => {
    let styleEl = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = STYLE_ID;
      styleEl.dataset.plugin = PACKAGE_NAME;
      styleEl.textContent = PLUGIN_CSS;
      document.head.appendChild(styleEl);
    }
    return () => {
      styleEl?.remove();
      controller.dispose();
    };
  });

  function HeroProbe({ sessionId }: { sessionId?: string }) {
    const ref = React.useRef<HTMLSpanElement | null>(null);
    React.useEffect(() => {
      const el = ref.current;
      const host = el?.closest('[data-conversation-region="chat"]') as HTMLElement | null;
      if (!host) return undefined;
      controller.show(host, sessionId || 'empty');
      return () => controller.hide(host);
    }, [sessionId]);
    return h('span', { ref, hidden: true, 'aria-hidden': 'true' });
  }

  function AsciifySettings({ t }: { t?: (key: string) => string }) {
    const enabled = React.useSyncExternalStore(
      (cb) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
      () => controller.isEnabled()
    );
    const label = (k: string, fallback: string) => (typeof t === 'function' ? t(k) : fallback);

    return h(
      'div',
      { className: 'dsh-asciify-settings' },
      h(
        'label',
        { style: { display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer' } },
        h('input', {
          type: 'checkbox',
          checked: enabled,
          onChange: (e: ChangeEvent<HTMLInputElement>) => {
            controller.setEnabled(e.currentTarget.checked);
            notify();
          },
        }),
        label('enabled', '启用地球/月球 ASCII 空态')
      ),
      h(
        'button',
        {
          type: 'button',
          onClick: () => controller.resetView(),
          style: { padding: '4px 10px', cursor: 'pointer' },
        },
        label('reset', '重置视角')
      )
    );
  }

  cordis.effect(() =>
    cordis.slots.inject('conversation.hero.options', () =>
      cordis.slots.register(
        { name: 'conversation.hero.options', id: 'dsh-asciify-hero', order: 900 },
        HeroProbe
      )
    )
  );

  cordis.effect(() =>
    cordis.slots.inject('plugins.bundle.config', () =>
      cordis.slots.register(
        { name: 'plugins.bundle.config', key: PACKAGE_NAME, locale: LOCALE_NS },
        AsciifySettings
      )
    )
  );
}
