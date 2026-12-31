import { ZeroStateMachine } from '../src/state/machine.ts';
import type { BusinessState, MachineOutput } from '../src/core/types.ts';
import { CelestialCamera, hitTestCelestial, INITIAL_PATROL_PHASE } from '../src/celestial/camera.ts';
import { CelestialRenderer } from '../src/celestial/renderer.ts';
import type { CelestialView } from '../src/celestial/types.ts';
import { CustomStageController } from '../src/custom/controller.ts';
import {
  clearSavedCustomAsset,
  loadSavedCustomAsset,
  readBackgroundMode,
  saveCustomAsset,
  writeBackgroundMode,
} from '../src/custom/storage.ts';
import type { BakedCustomAsset, PluginBackgroundMode } from '../src/custom/types.ts';
import { AsciifyConfigPopover, POPOVER_CSS } from '../src/plugin/config-popover.ts';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
}

// 注入配置弹层样式
const popoverStyle = document.createElement('style');
popoverStyle.textContent = `
.dsh-asciify-layer { position: absolute; inset: 0; overflow: hidden; pointer-events: none; z-index: 0; contain: strict; }
.dsh-asciify-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; pointer-events: none; opacity: 0; will-change: transform, opacity; }
${POPOVER_CSS}
`;
document.head.appendChild(popoverStyle);

const stageEl = el<HTMLElement>('stage');
const canvasEl = el<HTMLCanvasElement>('celestial-canvas');
const customLayerEl = el<HTMLDivElement>('custom-layer');
const customCanvasEl = el<HTMLCanvasElement>('custom-canvas');
const viewLabelEl = el<HTMLElement>('view-label');
const hudActionsEl = el<HTMLElement>('hud-actions');
const btnCustomEl = el<HTMLButtonElement>('btn-custom');
const btnThemeEl = el<HTMLButtonElement>('btn-theme');
const btnReadingEl = el<HTMLButtonElement>('btn-reading');
const btnResetEl = el<HTMLButtonElement>('btn-reset');
const heroGreetingEl = el<HTMLElement>('hero-greeting');
const mockHistoryEl = el<HTMLElement>('mock-history');
const mockUserEl = el<HTMLElement>('mock-user');
const exampleMessage = mockUserEl.textContent;
const readingRafNoteEl = el<HTMLElement>('reading-raf-note');
const composerWrapEl = el<HTMLElement>('composer-wrap');
const composerInputEl = el<HTMLInputElement>('composer-input');
const interactionHintEl = el<HTMLElement>('interaction-hint');
const perfTagEl = el<HTMLElement>('perf-tag');

const DARK_BG = '#080808';
const LIGHT_BG = '#f4f4f4';

const queryParams = new URLSearchParams(window.location.search);
const queryViewParam = queryParams.get('view');
const initialView: CelestialView =
  queryViewParam === 'orbit' || queryViewParam === 'moon-ambient' || queryViewParam === 'earth-ambient'
    ? queryViewParam
    : 'earth-ambient';
const queryPatrolRaw = queryParams.get('patrol');
const queryPatrol = queryPatrolRaw !== null ? Number(queryPatrolRaw) : Number.NaN;
const initialPatrol = Number.isFinite(queryPatrol) ? queryPatrol : INITIAL_PATROL_PHASE;
const queryMode = queryParams.get('mode');

const camera = new CelestialCamera(initialView, initialPatrol);
const renderer = new CelestialRenderer(canvasEl, () => {
  renderOneFrame();
  if (bgMode === 'celestial' && latestOutput?.shouldAnimate) startLoop();
});
const machine = new ZeroStateMachine({ resumeDelayMs: 120 });
const reducedMq = window.matchMedia('(prefers-reduced-motion: reduce)');

let isLight = false;
let bgMode: PluginBackgroundMode =
  queryMode === 'custom' || queryMode === 'celestial' ? queryMode : readBackgroundMode();
let savedCustomAsset: BakedCustomAsset | null = null;
let manualBusinessState: BusinessState = 'idle-zero';
let latestOutput: MachineOutput | null = null;
let rafId: number | null = null;
let rafCount = 0;
let lastTimestamp = 0;
let telemetryTick = 0;

const customController = new CustomStageController({
  layer: customLayerEl,
  canvas: customCanvasEl,
  isLight: () => isLight,
  isReducedMotion: () => reducedMq.matches,
});

const popover = new AsciifyConfigPopover({
  getMode: () => bgMode,
  getSavedAsset: () => savedCustomAsset,
  isLight: () => isLight,
  onModeChange: (mode) => setBgMode(mode),
  onSaveAsset: async (asset) => {
    savedCustomAsset = asset;
    const res = await saveCustomAsset(asset);
    customController.setAsset(asset);
    if (bgMode === 'custom' && manualBusinessState === 'idle-zero') {
      customController.summon();
    }
    syncViewUi(camera.getView());
    return res;
  },
  onClearAsset: async () => {
    savedCustomAsset = null;
    await clearSavedCustomAsset();
    customController.setAsset(null);
    syncViewUi(camera.getView());
  },
});

const VIEW_TEXT: Record<CelestialView, { label: string; hint: string }> = {
  'earth-ambient': {
    label: '地球',
    hint: '点击地球，收起至右上角并开始从右向左缓慢巡航',
  },
  orbit: {
    label: '高空巡航',
    hint: '点击地球或月球重新放大（自动记住巡航位置）',
  },
  'moon-ambient': {
    label: '月球',
    hint: '点击月球，回到高空巡航（从上次位置继续）',
  },
};

function currentBgHex(): string {
  return isLight ? LIGHT_BG : DARK_BG;
}

function syncViewUi(view: CelestialView): void {
  stageEl.dataset.view = bgMode === 'custom' ? 'custom' : view;
  btnCustomEl.classList.toggle('active', bgMode === 'custom');
  if (bgMode === 'custom') {
    viewLabelEl.textContent = savedCustomAsset ? `自定义 · ${savedCustomAsset.name}` : '自定义（待上传）';
    interactionHintEl.textContent = savedCustomAsset
      ? '点击空白处召唤自定义动画，播完或再次点击丝滑消散'
      : '点击右上角「自定义」上传 MP4 或 GIF';
    return;
  }
  const info = VIEW_TEXT[view];
  viewLabelEl.textContent = info.label;
  interactionHintEl.textContent = info.hint;
}

function setBgMode(next: PluginBackgroundMode): void {
  bgMode = next;
  writeBackgroundMode(next);
  if (next === 'custom') {
    stopLoop();
    canvasEl.style.visibility = 'hidden';
    renderer.releaseBackingStore();
    customController.setEmptyVisible(manualBusinessState === 'idle-zero' || manualBusinessState === 'composing', true);
  } else {
    customController.setEmptyVisible(false, false);
    canvasEl.style.visibility = 'visible';
  }
  syncViewUi(camera.getView());
  syncMachine();
}

function updatePerfTag(): void {
  const stats = renderer.getStats();
  perfTagEl.textContent = `rAF ${rafCount} · ${stats.medianMs.toFixed(1)} ms`;
  readingRafNoteEl.textContent = String(rafCount);
}

function renderOneFrame(): void {
  if (bgMode !== 'celestial' || !latestOutput || !latestOutput.visible) return;
  stageEl.classList.toggle('approaching', camera.getSnapshot().isSettling);
  renderer.render(camera.getSnapshot(), {
    bgHex: currentBgHex(),
    quietStrength: 1.0,
    activeStrength: 1.05,
    stateOpacityFactor: 1,
    reducedMotion: latestOutput.directive === 'static-first',
    showOrbitGuide: false,
  });
  updatePerfTag();
}

function stopLoop(): void {
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }
  lastTimestamp = 0;
}

function tick(now: number): void {
  rafId = null;
  if (bgMode !== 'celestial' || !latestOutput || !latestOutput.shouldAnimate || !latestOutput.visible || !renderer.ready) {
    return;
  }
  rafCount += 1;
  if (lastTimestamp === 0) lastTimestamp = now;
  const dt = Math.min(0.05, Math.max(0, (now - lastTimestamp) / 1000));
  lastTimestamp = now;

  const preSnap = camera.getSnapshot();
  const speed = preSnap.isSettling ? 1.0 : latestOutput.speedFactor;
  const snap = camera.step(dt * speed);
  stageEl.classList.toggle('approaching', snap.isSettling && snap.flightProgress < 0.6);

  renderer.render(snap, {
    bgHex: currentBgHex(),
    quietStrength: 1.0,
    activeStrength: 1.05,
    stateOpacityFactor: 1,
    reducedMotion: false,
    showOrbitGuide: false,
  });

  telemetryTick += 1;
  if (telemetryTick % 6 === 0) updatePerfTag();
  rafId = window.requestAnimationFrame(tick);
}

function startLoop(): void {
  if (bgMode !== 'celestial' || rafId !== null || !renderer.ready) return;
  lastTimestamp = 0;
  rafId = window.requestAnimationFrame(tick);
}

function applyMachineOutput(output: MachineOutput): void {
  latestOutput = output;
  const showHistory = manualBusinessState === 'reading' || manualBusinessState === 'streaming';
  mockHistoryEl.classList.toggle('visible', showHistory);
  heroGreetingEl.style.opacity = showHistory ? '0' : '1';
  btnReadingEl.classList.toggle('active', manualBusinessState === 'reading');
  btnReadingEl.textContent = manualBusinessState === 'reading' ? '回到空态' : '模拟阅读态';

  if (showHistory) {
    interactionHintEl.textContent = '本地预览，消息不会发送';
  } else {
    syncViewUi(camera.getView());
  }

  if (bgMode === 'custom') {
    stopLoop();
    customController.setEmptyVisible(!showHistory, true);
    return;
  }

  if (output.visible) {
    canvasEl.style.visibility = 'visible';
    renderer.syncSize();
  }

  renderer.present(output, camera.getSnapshot(), reducedMq.matches, isLight, () => {
    if (!latestOutput?.visible && !renderer.isPresenting) {
      canvasEl.style.visibility = 'hidden';
      renderer.releaseBackingStore();
    }
  });
  if (!output.visible || output.directive === 'stop-hidden') {
    stopLoop();
    updatePerfTag();
    return;
  }

  if (output.directive === 'static-first') {
    stopLoop();
    camera.snap();
    renderOneFrame();
    return;
  }

  startLoop();
}

machine.subscribe(applyMachineOutput);

function syncMachine(overrides?: Partial<{ businessState: BusinessState }>): void {
  machine.update({
    enabled: bgMode === 'celestial',
    mounted: true,
    pageVisible: document.visibilityState === 'visible',
    sessionConfirmed: true,
    sessionKey: 'default',
    reducedMotion: reducedMq.matches,
    businessState: manualBusinessState,
    ...overrides,
  });
}

composerWrapEl.addEventListener('click', (e) => e.stopPropagation());
hudActionsEl.addEventListener('click', (e) => e.stopPropagation());

stageEl.addEventListener('pointermove', (e) => {
  if (bgMode === 'custom') {
    stageEl.style.cursor = savedCustomAsset ? 'pointer' : 'default';
    return;
  }
  const rect = stageEl.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  camera.setPointer((x / Math.max(1, rect.width)) * 2 - 1, (y / Math.max(1, rect.height)) * 2 - 1);

  const snap = camera.getSnapshot();
  const hit = hitTestCelestial(snap, rect.width, rect.height, x, y);
  if (snap.targetView === 'orbit' && !snap.isSettling) {
    renderer.setHoveredBody(hit);
  } else {
    renderer.setHoveredBody('space');
  }
  stageEl.style.cursor = hit === 'space' ? 'default' : 'pointer';
});

stageEl.addEventListener('pointerleave', () => {
  camera.setPointer(0, 0);
  renderer.setHoveredBody('space');
});

stageEl.addEventListener('click', (e) => {
  if (popover.isOpen || manualBusinessState === 'reading' || manualBusinessState === 'streaming') return;
  if (bgMode === 'custom') {
    if (savedCustomAsset) {
      customController.toggleSummon();
    }
    return;
  }
  if (!latestOutput || !latestOutput.visible) return;
  const rect = stageEl.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  const prev = camera.getView();
  const next = camera.handleClick(x, y, rect.width, rect.height);
  if (next !== prev) {
    syncViewUi(next);
    if (latestOutput.directive === 'static-first') {
      camera.snap();
      renderOneFrame();
    }
  }
});

btnCustomEl.addEventListener('click', () => popover.open());

btnThemeEl.addEventListener('click', () => {
  isLight = !isLight;
  document.documentElement.dataset.theme = isLight ? 'light' : 'dark';
  document.documentElement.style.setProperty('--user-bg', currentBgHex());
  btnThemeEl.textContent = isLight ? '深色' : '浅色';
  if (bgMode === 'custom') {
    customController.refreshTheme();
  } else {
    renderOneFrame();
  }
});

btnReadingEl.addEventListener('click', () => {
  manualBusinessState = manualBusinessState === 'reading' ? 'idle-zero' : 'reading';
  if (manualBusinessState === 'reading') mockUserEl.textContent = exampleMessage;
  syncMachine();
});

btnResetEl.addEventListener('click', () => {
  manualBusinessState = 'idle-zero';
  if (bgMode === 'custom') {
    customController.summon();
    syncMachine();
    return;
  }
  camera.setPatrolPhase(INITIAL_PATROL_PHASE);
  camera.setView('earth-ambient');
  syncViewUi('earth-ambient');
  syncMachine();
  if (latestOutput?.directive === 'static-first') {
    camera.snap();
    renderOneFrame();
  }
});

composerInputEl.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.isComposing || event.repeat) return;
  const message = composerInputEl.value.trim();
  if (!message) return;
  mockUserEl.textContent = message;
  composerInputEl.value = '';
  manualBusinessState = 'reading';
  syncMachine();
});

composerInputEl.addEventListener('focus', () => {
  if (manualBusinessState === 'idle-zero') {
    customController.setComposing(true);
    syncMachine({ businessState: 'composing' });
  }
});
composerInputEl.addEventListener('blur', () => {
  if (manualBusinessState === 'idle-zero') {
    customController.setComposing(false);
    syncMachine({ businessState: 'idle-zero' });
  }
});

document.addEventListener('visibilitychange', () => {
  if (bgMode === 'custom') {
    const visible =
      document.visibilityState === 'visible' &&
      (manualBusinessState === 'idle-zero' || manualBusinessState === 'composing');
    customController.setEmptyVisible(visible, false);
  }
  syncMachine();
});
reducedMq.addEventListener('change', () => syncMachine());

const resizeObserver = new ResizeObserver((entries) => {
  const box = entries[0]?.contentRect;
  if (bgMode === 'custom') {
    customController.syncSize(box?.width, box?.height);
  } else if (latestOutput?.visible && renderer.syncSize(box?.width, box?.height)) {
    renderOneFrame();
  }
});
resizeObserver.observe(stageEl);

window.addEventListener('beforeunload', () => {
  stopLoop();
  popover.close();
  resizeObserver.disconnect();
  machine.dispose();
  customController.dispose();
  renderer.dispose();
});

void loadSavedCustomAsset().then((asset) => {
  if (!asset) return;
  savedCustomAsset = asset;
  customController.setAsset(asset);
  syncViewUi(camera.getView());
});

document.documentElement.style.setProperty('--user-bg', currentBgHex());
syncViewUi(initialView);
syncMachine();
