import React from 'react';
import type { ChangeEvent } from 'react';
import { CelestialCamera, hitTestCelestial } from '../celestial/camera.ts';
import { CelestialRenderer } from '../celestial/renderer.ts';
import { CustomStageController } from '../custom/controller.ts';
import {
  clearSavedCustomAsset,
  loadSavedCustomAsset,
  readBackgroundMode,
  saveCustomAsset,
  writeBackgroundMode,
} from '../custom/storage.ts';
import type { BakedCustomAsset, PluginBackgroundMode } from '../custom/types.ts';
import { ZeroStateMachine } from '../state/machine.ts';
import type { MachineOutput } from '../core/types.ts';
import { AsciifyConfigPopover, POPOVER_CSS } from './config-popover.ts';
import {
  detectLocale,
  formatLocaleMessage,
  LOCALE_MESSAGES,
  type AsciifyLocale,
  type LocaleKey,
} from './i18n.ts';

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
  flex-wrap: wrap;
  gap: 10px;
  font-size: 13px;
}
${POPOVER_CSS}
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
 * 独立于 React 渲染周期的空态宿主控制器：
 * - 互斥运行「地球 / 月球星体」与「自定义 MP4/GIF 动画」，永不同时占用两套 WebGL 上下文
 * - 自定义模式采用类原生鲸鱼交互：默认静默零显存，点击空白丝滑涌现，播完或再点丝滑消散并回收 1×1 显存
 * - 双入口打开极简实时抠像配置浮层（官方插件配置插槽 + 空态角落极淡按钮）
 */
class AsciifyHostController {
  private host: HTMLElement | null = null;
  private layer: HTMLDivElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private fab: HTMLButtonElement | null = null;
  private noticeEl: HTMLDivElement | null = null;
  private renderer: CelestialRenderer | null = null;
  private customController: CustomStageController | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private themeObserver: MutationObserver | null = null;
  private reducedMq: MediaQueryList | null = null;

  private readonly camera = new CelestialCamera('earth-ambient', readPatrolPhase());
  private readonly machine = new ZeroStateMachine({ resumeDelayMs: 120 });
  private readonly popover: AsciifyConfigPopover;

  private enabled = readEnabled();
  private bgMode: PluginBackgroundMode = readBackgroundMode();
  private savedAsset: BakedCustomAsset | null = null;
  private sessionKey = 'default';
  private heroVisible = false;
  private composing = false;
  private rafId: number | null = null;
  private lastTs = 0;
  private lastDrawTs = 0;
  private patrolSaveCounter = 0;
  private latestOutput: MachineOutput | null = null;
  private webglUnavailable = false;
  private webglNoticeDismissed = false;
  private disposed = false;
  private onStateNotify?: () => void;
  private getLocaleFn: () => AsciifyLocale;

  constructor(onStateNotify?: () => void, getLocale?: () => AsciifyLocale) {
    this.onStateNotify = onStateNotify;
    this.getLocaleFn = getLocale ?? (() => detectLocale());
    this.reducedMq = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
    this.machine.subscribe((out) => this.applyMachineOutput(out));

    this.popover = new AsciifyConfigPopover({
      getMode: () => this.bgMode,
      getSavedAsset: () => this.savedAsset,
      isLight: () => !isDarkTheme(),
      getLocale: () => this.getLocaleFn(),
      getWebglError: () => (this.webglUnavailable ? this.t('webglUnavailable') : null),
      onModeChange: (mode) => this.setBackgroundMode(mode),
      onSaveAsset: async (asset) => {
        this.savedAsset = asset;
        const result = await saveCustomAsset(asset);
        this.customController?.setAsset(asset);
        this.onStateNotify?.();
        if (this.bgMode === 'custom' && this.heroVisible && this.enabled) {
          this.syncWhaleVisibility();
          this.customController?.summon();
        }
        return result;
      },
      onClearAsset: async () => {
        this.savedAsset = null;
        await clearSavedCustomAsset();
        this.customController?.setAsset(null);
        this.syncWhaleVisibility();
        this.onStateNotify?.();
      },
      onClose: () => {
        if (this.fab) this.fab.dataset.open = '0';
      },
    });

    // 仅在当前处于自定义模式时按需从 IndexedDB 恢复紧凑帧；星体模式下零 IDB 读取与零额外内存占用
    if (this.bgMode === 'custom') {
      void this.ensureSavedAssetLoaded();
    }

    document.addEventListener('visibilitychange', this.onEnvChange);
    this.reducedMq?.addEventListener('change', this.onEnvChange);

    this.themeObserver = new MutationObserver(() => {
      this.syncFabTheme();
      if (this.bgMode === 'custom') {
        this.customController?.refreshTheme();
      } else if (this.latestOutput?.visible) {
        this.renderSingleFrame();
      }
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
    if (this.bgMode === 'custom') {
      const visible = document.visibilityState === 'visible' && this.heroVisible && this.enabled;
      this.customController?.setEmptyVisible(visible, false);
    }
    this.syncMachine();
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (this.bgMode !== 'celestial') return;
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
        this.customController?.setComposing(true);
        this.syncMachine();
      }
    }
  };

  private readonly onFocusOut = (e: FocusEvent): void => {
    if (!this.composing) return;
    const next = e.relatedTarget as HTMLElement | null;
    if (!next?.closest('[data-conversation-region="composer"], textarea, [contenteditable="true"]')) {
      this.composing = false;
      this.customController?.setComposing(false);
      this.syncMachine();
    }
  };

  private readonly onHostClick = (e: MouseEvent): void => {
    if (!this.host || !this.enabled || !this.heroVisible) return;
    if (e.button !== 0 || e.defaultPrevented || this.popover.isOpen) return;
    const sel = window.getSelection?.()?.toString().trim();
    if (sel) return;

    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        '.dsh-asciify-fab, .dsh-asciify-notice, .dsh-asciify-backdrop, button, a, input, textarea, select, label, [role="button"], [role="textbox"], [role="combobox"], [role="option"], [role="menuitem"], [contenteditable="true"], form'
      )
    ) {
      return;
    }

    // 自定义模式：点击空态空白丝滑召唤或提前收起（类原生鲸鱼交互）
    if (this.bgMode === 'custom') {
      if (this.savedAsset) {
        this.customController?.toggleSummon();
      }
      return;
    }

    // 星体模式：仅点击地球或月球本体时切换视角
    if (!this.latestOutput?.visible) return;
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
    if (this.bgMode === 'custom') {
      this.customController?.setEmptyVisible(next && this.heroVisible, false);
    }
    this.syncFabVisibility();
    this.syncWhaleVisibility();
    this.syncMachine();
    this.onStateNotify?.();
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  getBackgroundMode(): PluginBackgroundMode {
    return this.bgMode;
  }

  private async ensureSavedAssetLoaded(): Promise<void> {
    if (this.savedAsset || this.disposed) return;
    const asset = await loadSavedCustomAsset();
    if (this.disposed || !asset) return;
    if (this.bgMode === 'custom' || this.popover.isOpen) {
      this.savedAsset = asset;
      this.customController?.setAsset(asset);
      this.syncWhaleVisibility();
      this.onStateNotify?.();
    }
  }

  setBackgroundMode(next: PluginBackgroundMode): void {
    if (next === this.bgMode) return;
    this.bgMode = next;
    writeBackgroundMode(next);

    if (next === 'celestial') {
      // 切回星体模式时立即从 JS 内存释放自定义帧（IndexedDB 持久副本保留，切回自定义时毫秒恢复）
      this.savedAsset = null;
    } else {
      void this.ensureSavedAssetLoaded();
    }

    // 互斥释放旧模式的 WebGL 上下文，确保两套引擎永不同时驻留显存
    if (this.host) {
      this.rebuildActiveEngine();
    }
    this.syncWhaleVisibility();
    this.syncMachine();
    this.onStateNotify?.();
  }

  openConfigPopover(): void {
    if (this.fab) this.fab.dataset.open = '1';
    void this.ensureSavedAssetLoaded().then(() => {
      if (!this.disposed) this.popover.open();
    });
  }

  resetView(): void {
    if (this.bgMode === 'custom') {
      this.customController?.summon();
      return;
    }
    this.camera.setView('earth-ambient');
    if (this.latestOutput?.directive === 'static-first') {
      this.camera.snap();
      this.renderSingleFrame();
    }
  }

  show(host: HTMLElement): void {
    if (this.disposed) return;
    if (this.host !== host) {
      this.unmountCanvas();
      this.mountCanvas(host);
    }
    this.sessionKey = host.dataset.conversationSession || 'empty';
    this.heroVisible = true;
    this.syncFabVisibility();
    if (this.bgMode === 'custom' && this.enabled) {
      this.customController?.setEmptyVisible(true, true);
    }
    this.syncWhaleVisibility();
    this.syncMachine();
  }

  hide(host: HTMLElement): void {
    if (this.host !== host) return;
    this.heroVisible = false;
    this.syncFabVisibility();
    if (this.bgMode === 'custom') {
      const session = this.host?.dataset.conversationSession;
      const sameSession = !session || session === this.sessionKey;
      this.customController?.setEmptyVisible(false, sameSession);
    }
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
    host.prepend(layer);
    this.layer = layer;

    // 空态角落极淡配置入口（平时 opacity 0.16 几乎隐形，悬停微显，进入对话自动隐藏）
    const fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'dsh-asciify-fab';
    const fabLabel = this.t('fabTitle');
    fab.title = fabLabel;
    fab.setAttribute('aria-label', fabLabel);
    fab.textContent = '✦';
    fab.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openConfigPopover();
    });
    host.appendChild(fab);
    this.fab = fab;
    this.syncFabTheme();
    this.syncFabVisibility();

    this.rebuildActiveEngine();

    this.resizeObserver = new ResizeObserver((entries) => {
      if (host.dataset.contentPhase === 'active') return;
      const box = entries[0]?.contentRect;
      if (this.bgMode === 'custom') {
        this.customController?.syncSize(box?.width, box?.height);
      } else if (this.latestOutput?.visible && this.renderer?.syncSize(box?.width, box?.height)) {
        this.renderSingleFrame();
      }
    });
    this.resizeObserver.observe(layer);

    host.addEventListener('pointermove', this.onPointerMove, { passive: true });
    host.addEventListener('click', this.onHostClick);
    host.addEventListener('focusin', this.onFocusIn);
    host.addEventListener('focusout', this.onFocusOut);
  }

  /** 按当前模式按需挂载唯一一个 WebGL2 画布（自定义模式下彻底不加载 NASA 2K 贴图） */
  private rebuildActiveEngine(): void {
    this.stopLoop();
    this.renderer?.dispose();
    this.renderer = null;
    this.customController?.dispose();
    this.customController = null;
    this.canvas?.remove();
    this.canvas = null;

    if (!this.layer || !this.host) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'dsh-asciify-canvas';
    this.layer.appendChild(canvas);
    this.canvas = canvas;

    if (this.bgMode === 'custom') {
      this.customController = new CustomStageController({
        layer: this.layer,
        canvas,
        isLight: () => !isDarkTheme(),
        isReducedMotion: () => Boolean(this.reducedMq?.matches),
        onActivityChange: () => this.syncWhaleVisibility(),
        onWebglUnavailable: () => this.handleWebglUnavailable(),
      });
      this.customController.setComposing(this.composing);
      this.customController.setAsset(this.savedAsset);
      if (this.heroVisible && this.enabled) {
        this.customController.setEmptyVisible(true, true);
      }
      return;
    }

    this.layer.style.display = '';
    try {
      this.renderer = new CelestialRenderer(
        canvas,
        () => {
          this.webglUnavailable = false;
          this.syncWhaleVisibility();
          this.renderSingleFrame();
          if (this.latestOutput?.shouldAnimate) this.startLoop();
        },
        DSH_MAP_URLS,
        {
          onContextLost: () => {
            this.stopLoop();
          },
          onContextRestored: () => {
            if (this.bgMode !== 'celestial' || this.disposed) return;
            this.renderer?.syncSize();
            this.renderSingleFrame();
            if (this.latestOutput?.shouldAnimate) this.startLoop();
          },
        }
      );
    } catch (err) {
      console.warn('[dsh-asciify] WebGL2 init failed:', err);
      this.handleWebglUnavailable();
    }
  }

  private t(key: LocaleKey): string {
    return formatLocaleMessage(this.getLocaleFn(), key);
  }

  private handleWebglUnavailable(): void {
    this.webglUnavailable = true;
    this.syncWhaleVisibility();
    this.showWebglNotice();
    this.onStateNotify?.();
  }

  private showWebglNotice(): void {
    if (this.webglNoticeDismissed || !this.host || this.noticeEl || !this.enabled) return;
    const notice = document.createElement('div');
    notice.className = 'dsh-asciify-notice';
    notice.setAttribute('role', 'status');
    notice.setAttribute('aria-live', 'polite');
    notice.dataset.light = isDarkTheme() ? '0' : '1';

    const text = document.createElement('span');
    text.textContent = this.t('webglUnavailable');
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'dsh-asciify-notice-close';
    dismiss.setAttribute('aria-label', this.t('dismissNotice'));
    dismiss.textContent = '×';
    dismiss.addEventListener('click', (e) => {
      e.stopPropagation();
      this.webglNoticeDismissed = true;
      notice.remove();
      if (this.noticeEl === notice) this.noticeEl = null;
    });

    notice.append(text, dismiss);
    this.host.appendChild(notice);
    this.noticeEl = notice;
    this.syncFabVisibility();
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
    this.customController?.dispose();
    this.customController = null;
    this.fab?.remove();
    this.fab = null;
    this.noticeEl?.remove();
    this.noticeEl = null;
    this.layer?.remove();
    this.layer = null;
    this.canvas = null;
    this.host = null;
  }

  private syncFabTheme(): void {
    const light = isDarkTheme() ? '0' : '1';
    if (this.fab) this.fab.dataset.light = light;
    if (this.noticeEl) this.noticeEl.dataset.light = light;
  }

  private syncFabVisibility(): void {
    if (this.fab) {
      this.fab.style.display = this.heroVisible ? 'inline-flex' : 'none';
    }
    if (this.noticeEl) {
      this.noticeEl.style.display = this.heroVisible && this.enabled ? 'inline-flex' : 'none';
    }
  }

  private syncWhaleVisibility(): void {
    if (!this.host) return;
    if (!this.enabled) {
      this.host.removeAttribute('data-dsh-asciify');
      return;
    }
    if (this.bgMode === 'custom') {
      // 自定义模式存在素材、开启零散星空或正在退场时隐藏原生鲸鱼
      const hideWhale = Boolean(
        (this.heroVisible && (this.savedAsset || this.customController?.starfieldEnabled)) ||
          this.customController?.isActive
      );
      this.host.toggleAttribute('data-dsh-asciify', hideWhale);
      return;
    }
    // 等待贴图和恢复防抖期间也保持接管，避免新会话闪出原生鲸鱼。
    const active = Boolean(this.renderer && (this.heroVisible || this.renderer.isPresenting));
    this.host.toggleAttribute('data-dsh-asciify', active);
  }

  private syncMachine(): void {
    const session = this.host?.dataset.conversationSession;
    this.machine.update({
      enabled: this.enabled && this.bgMode === 'celestial',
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
    if (this.bgMode !== 'celestial' || !this.canvas || !this.layer) return;
    if (!output.shouldAnimate) this.stopLoop();

    if (output.visible) {
      if (this.layer.style.display === 'none') {
        this.layer.style.display = '';
        this.renderer?.syncSize();
      }
      this.canvas.style.willChange = 'transform, opacity';
    }

    const syncLayerRest = () => {
      const active = Boolean(this.renderer && (this.latestOutput?.visible || this.renderer.isPresenting));
      this.syncWhaleVisibility();
      if (!active && this.layer && this.canvas) {
        this.layer.style.display = 'none';
        this.canvas.style.willChange = 'auto';
        this.renderer?.releaseBackingStore();
      }
    };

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
    if (this.bgMode !== 'celestial' || !this.renderer?.ready || !this.latestOutput?.visible) return;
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
    if (
      this.bgMode !== 'celestial' ||
      !this.latestOutput?.shouldAnimate ||
      !this.latestOutput.visible ||
      !this.renderer?.ready
    ) {
      return;
    }

    const snapBefore = this.camera.getSnapshot();
    const adaptiveGap = this.renderer.minFrameIntervalMs;
    const minGap = this.composing && !snapBefore.isSettling ? Math.max(32, adaptiveGap) : adaptiveGap;
    if (minGap > 0 && now - this.lastDrawTs < minGap) {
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
    this.popover.close();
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
    current?: string;
    language?: string;
    register: (ns: string, dict: Record<string, Record<string, string>>) => () => void;
  };
  slots: {
    inject: (name: string, fn: () => () => void) => () => void;
    register: (opts: Record<string, unknown>, comp: unknown) => () => void;
  };
}): void {
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((fn) => fn());
  const resolveLocale = (): AsciifyLocale => detectLocale(cordis.locale?.current ?? cordis.locale?.language);
  const controller = new AsciifyHostController(notify, resolveLocale);

  if (cordis.locale?.register) {
    cordis.effect(() => cordis.locale!.register(LOCALE_NS, LOCALE_MESSAGES));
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

  // DSH 先挂载 hero.frame，分配会话 ID 后才有 hero.options。
  // 将探针放在与原生鲸鱼相同的插槽，保持宿主 children 的位置和生命周期。
  function HeroFrame({ hero, children }: { hero: boolean; children: unknown }) {
    const ref = React.useRef<HTMLSpanElement | null>(null);
    React.useEffect(() => {
      if (!hero) return;
      const host = ref.current?.closest<HTMLElement>('[data-conversation-region="chat"]');
      if (!host) return undefined;
      controller.show(host);
      const sessions = new MutationObserver(() => {
        if (host.dataset.contentPhase === 'hero') controller.show(host);
      });
      sessions.observe(host, { attributes: true, attributeFilter: ['data-conversation-session'] });
      return () => {
        sessions.disconnect();
        controller.hide(host);
      };
    }, [hero]);
    return h(React.Fragment, null, children, hero ? h('span', { ref, hidden: true, 'aria-hidden': 'true' }) : null);
  }

  function AsciifySettings({ t }: { t?: (key: string) => string }) {
    const enabled = React.useSyncExternalStore(
      (cb) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
      () => controller.isEnabled()
    );
    const mode = React.useSyncExternalStore(
      (cb) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
      () => controller.getBackgroundMode()
    );
    const loc = resolveLocale();
    const label = (k: LocaleKey) => (typeof t === 'function' ? t(k) : formatLocaleMessage(loc, k));
    const modeLabel = mode === 'custom' ? label('modeCustom') : label('modeCelestial');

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
        `${label('enabled')} (${modeLabel})`
      ),
      h(
        'div',
        { style: { display: 'inline-flex', gap: '8px' } },
        h(
          'button',
          {
            type: 'button',
            onClick: () => controller.openConfigPopover(),
            style: { padding: '4px 10px', cursor: 'pointer' },
          },
          label('configure')
        ),
        h(
          'button',
          {
            type: 'button',
            onClick: () => controller.resetView(),
            style: { padding: '4px 10px', cursor: 'pointer' },
          },
          label('reset')
        )
      )
    );
  }

  cordis.effect(() =>
    cordis.slots.inject('conversation.hero.frame', () =>
      cordis.slots.register(
        { name: 'conversation.hero.frame', id: 'dsh-asciify-hero', order: 900 },
        HeroFrame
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
