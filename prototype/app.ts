import { ZeroStateMachine } from '../src/state/machine.ts';
import type { BusinessState, MachineOutput } from '../src/core/types.ts';
import { CelestialCamera, hitTestCelestial, INITIAL_PATROL_PHASE } from '../src/celestial/camera.ts';
import { CelestialRenderer } from '../src/celestial/renderer.ts';
import type { CelestialView } from '../src/celestial/types.ts';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
}

const stageEl = el<HTMLElement>('stage');
const canvasEl = el<HTMLCanvasElement>('celestial-canvas');
const viewLabelEl = el<HTMLElement>('view-label');
const hudActionsEl = el<HTMLElement>('hud-actions');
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

const camera = new CelestialCamera(initialView, initialPatrol);
const renderer = new CelestialRenderer(canvasEl, () => {
  renderOneFrame();
  if (latestOutput?.shouldAnimate) startLoop();
});
const machine = new ZeroStateMachine({ resumeDelayMs: 120 });

let isLight = false;
let manualBusinessState: BusinessState = 'idle-zero';
let latestOutput: MachineOutput | null = null;
let rafId: number | null = null;
let rafCount = 0;
let lastTimestamp = 0;
let telemetryTick = 0;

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
  stageEl.dataset.view = view;
  const info = VIEW_TEXT[view];
  viewLabelEl.textContent = info.label;
  interactionHintEl.textContent = info.hint;
}

function updatePerfTag(): void {
  const stats = renderer.getStats();
  perfTagEl.textContent = `rAF ${rafCount} · ${stats.medianMs.toFixed(1)} ms`;
  readingRafNoteEl.textContent = String(rafCount);
}

function renderOneFrame(): void {
  if (!latestOutput || !latestOutput.visible) return;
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
  if (!latestOutput || !latestOutput.shouldAnimate || !latestOutput.visible || !renderer.ready) {
    return;
  }
  rafCount += 1;
  if (lastTimestamp === 0) {
    lastTimestamp = now;
  }
  const dt = Math.min(0.05, Math.max(0, (now - lastTimestamp) / 1000));
  lastTimestamp = now;

  // 飞行穿梭期间忽略 composing 降速，保证转场始终丝滑利落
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
  if (telemetryTick % 6 === 0) {
    updatePerfTag();
  }
  rafId = window.requestAnimationFrame(tick);
}

function startLoop(): void {
  if (rafId !== null || !renderer.ready) return;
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
  interactionHintEl.textContent = showHistory ? '本地预览，消息不会发送' : VIEW_TEXT[camera.getView()].hint;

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

const reducedMq = window.matchMedia('(prefers-reduced-motion: reduce)');
function syncMachine(overrides?: Partial<{ businessState: BusinessState }>): void {
  machine.update({
    enabled: true,
    mounted: true,
    pageVisible: document.visibilityState === 'visible',
    sessionConfirmed: true,
    sessionKey: 'default',
    reducedMotion: reducedMq.matches,
    businessState: manualBusinessState,
    ...overrides,
  });
}

// 阻止控件区点击冒泡到舞台
composerWrapEl.addEventListener('click', (e) => e.stopPropagation());
hudActionsEl.addEventListener('click', (e) => e.stopPropagation());

// 悬停视差与星体高亮
stageEl.addEventListener('pointermove', (e) => {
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

// 核心交互：点击触发宏观 ↔ 微观高速穿梭
stageEl.addEventListener('click', (e) => {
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

btnThemeEl.addEventListener('click', () => {
  isLight = !isLight;
  document.documentElement.dataset.theme = isLight ? 'light' : 'dark';
  document.documentElement.style.setProperty('--user-bg', currentBgHex());
  btnThemeEl.textContent = isLight ? '深色' : '浅色';
  renderOneFrame();
});

btnReadingEl.addEventListener('click', () => {
  manualBusinessState = manualBusinessState === 'reading' ? 'idle-zero' : 'reading';
  if (manualBusinessState === 'reading') mockUserEl.textContent = exampleMessage;
  syncMachine();
});

btnResetEl.addEventListener('click', () => {
  manualBusinessState = 'idle-zero';
  camera.setPatrolPhase(INITIAL_PATROL_PHASE);
  camera.setView('earth-ambient');
  syncViewUi('earth-ambient');
  syncMachine();
  if (latestOutput?.directive === 'static-first') {
    camera.snap();
    renderOneFrame();
  }
});

// 在原型里模拟发出第一条消息，输入法选字时的 Enter 不触发退场。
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
    syncMachine({ businessState: 'composing' });
  }
});
composerInputEl.addEventListener('blur', () => {
  if (manualBusinessState === 'idle-zero') {
    syncMachine({ businessState: 'idle-zero' });
  }
});

document.addEventListener('visibilitychange', () => syncMachine());
reducedMq.addEventListener('change', () => syncMachine());

const resizeObserver = new ResizeObserver((entries) => {
  const box = entries[0]?.contentRect;
  if (latestOutput?.visible && renderer.syncSize(box?.width, box?.height)) {
    renderOneFrame();
  }
});
resizeObserver.observe(canvasEl);

window.addEventListener('beforeunload', () => {
  stopLoop();
  resizeObserver.disconnect();
  machine.dispose();
  renderer.dispose();
});

// 纹理就绪后由 renderer 请求重绘，减少动态模式下无需启动动画循环。
document.documentElement.style.setProperty('--user-bg', currentBgHex());
syncViewUi(initialView);
syncMachine();

