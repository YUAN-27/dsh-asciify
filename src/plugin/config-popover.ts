import { decodeCustomMediaClip, probeCustomMedia } from '../custom/gif-mp4-decoder.ts';
import { bakeCustomAsset, matteFrameRgba } from '../custom/matting.ts';
import { disposePreviewScratch, renderMattingPreview2d } from '../custom/renderer.ts';
import {
  DEFAULT_CUSTOM_CONFIG,
  type BakedCustomAsset,
  type CustomMattingMode,
  type CustomPlaybackConfig,
  type CustomRenderStyle,
  type DecodedMediaClip,
  type MediaProbeInfo,
  type PluginBackgroundMode,
} from '../custom/types.ts';

export const POPOVER_CSS = `
.dsh-asciify-fab {
  position: absolute;
  right: 16px;
  bottom: 14px;
  z-index: 6;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.10);
  background: rgba(19, 20, 22, 0.56);
  color: rgba(244, 245, 247, 0.84);
  backdrop-filter: blur(8px);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  opacity: 0.16;
  transition: opacity 180ms ease, transform 160ms ease, background-color 160ms ease, border-color 160ms ease;
  font-family: 'JetBrains Mono', Consolas, monospace;
  font-size: 12px;
  padding: 0;
  pointer-events: auto;
  touch-action: manipulation;
}
.dsh-asciify-fab:hover,
.dsh-asciify-fab:focus-visible,
.dsh-asciify-fab[data-open="1"] {
  opacity: 0.94;
  background: rgba(24, 25, 28, 0.86);
  border-color: rgba(255, 255, 255, 0.18);
  transform: translateY(-1px);
}
.dsh-asciify-fab:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px #0a0b0d, 0 0 0 4px #5e6ad2;
}
.dsh-asciify-fab[data-light="1"] {
  background: rgba(255, 255, 255, 0.72);
  border-color: rgba(15, 20, 30, 0.12);
  color: rgba(18, 20, 24, 0.82);
}

.dsh-asciify-backdrop {
  position: fixed;
  inset: 0;
  z-index: 9998;
  background: rgba(0, 0, 0, 0.52);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}
.dsh-asciify-panel {
  --af-bg: #131416;
  --af-surface: #0c0d0f;
  --af-card: rgba(255, 255, 255, 0.022);
  --af-elevated: #212327;
  --af-hover: rgba(255, 255, 255, 0.055);
  --af-border: rgba(255, 255, 255, 0.08);
  --af-divider: rgba(255, 255, 255, 0.055);
  --af-text: #f4f5f7;
  --af-text-2: #9ba1ae;
  --af-text-3: #686e7b;
  --af-accent: #5e6ad2;
  --af-accent-soft: rgba(94, 106, 210, 0.24);
  --af-primary-bg: #f4f5f7;
  --af-primary-fg: #0b0c0e;
  --af-danger: #f06a6a;
  --af-track: rgba(255, 255, 255, 0.12);
  color-scheme: dark;
  width: min(376px, calc(100vw - 32px));
  max-height: calc(100vh - 40px);
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  border-radius: 12px;
  box-sizing: border-box;
  border: 1px solid var(--af-border);
  background: var(--af-bg);
  color: var(--af-text);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06), 0 24px 64px -12px rgba(0, 0, 0, 0.78), 0 0 0 1px rgba(0, 0, 0, 0.45);
  font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-size: 12.5px;
  line-height: 1.45;
  -webkit-font-smoothing: antialiased;
  display: flex;
  flex-direction: column;
}
.dsh-asciify-panel[data-light="1"] {
  --af-bg: #ffffff;
  --af-surface: #f4f5f7;
  --af-card: #fafbfc;
  --af-elevated: #ffffff;
  --af-hover: rgba(15, 20, 30, 0.045);
  --af-border: rgba(15, 20, 30, 0.09);
  --af-divider: rgba(15, 20, 30, 0.065);
  --af-text: #121418;
  --af-text-2: #575e6b;
  --af-text-3: #868e9c;
  --af-accent: #5e6ad2;
  --af-accent-soft: rgba(94, 106, 210, 0.16);
  --af-primary-bg: #121418;
  --af-primary-fg: #ffffff;
  --af-danger: #d63c3c;
  --af-track: rgba(15, 20, 30, 0.14);
  color-scheme: light;
  box-shadow: 0 20px 52px -12px rgba(15, 20, 30, 0.18), 0 0 0 1px rgba(15, 20, 30, 0.04);
}
.dsh-asciify-panel button,
.dsh-asciify-panel input {
  font-family: inherit;
  touch-action: manipulation;
}
.dsh-asciify-panel button:focus-visible,
.dsh-asciify-panel input:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--af-bg), 0 0 0 3.5px var(--af-accent);
}

.dsh-af-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px 11px;
  border-bottom: 1px solid var(--af-divider);
}
.dsh-af-title-wrap {
  display: flex;
  align-items: baseline;
  gap: 7px;
  min-width: 0;
}
.dsh-af-title {
  margin: 0;
  font-weight: 560;
  font-size: 13px;
  letter-spacing: -0.01em;
  color: var(--af-text);
}
.dsh-af-brand {
  font-family: 'JetBrains Mono', ui-monospace, Consolas, monospace;
  font-size: 10.5px;
  color: var(--af-text-3);
  letter-spacing: 0.01em;
}
.dsh-af-close {
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--af-text-3);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
  transition: background-color 140ms ease, color 140ms ease;
}
.dsh-af-close:hover {
  background: var(--af-hover);
  color: var(--af-text);
}

.dsh-af-body {
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.dsh-af-seg {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
  padding: 2px;
  border-radius: 8px;
  background: var(--af-surface);
  border: 1px solid var(--af-divider);
}
.dsh-af-seg button {
  height: 28px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--af-text-2);
  border-radius: 6px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
  letter-spacing: -0.005em;
  transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
}
.dsh-af-seg button:hover:not([data-active="1"]) {
  color: var(--af-text);
}
.dsh-af-seg button[data-active="1"] {
  background: var(--af-elevated);
  border-color: var(--af-border);
  color: var(--af-text);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.28);
}

.dsh-af-celestial-note {
  padding: 12px 13px;
  border-radius: 8px;
  background: var(--af-card);
  border: 1px solid var(--af-divider);
  color: var(--af-text-2);
  font-size: 12px;
  line-height: 1.55;
}
.dsh-af-celestial-note strong {
  display: block;
  color: var(--af-text);
  font-weight: 520;
  margin-bottom: 3px;
}

.dsh-af-media-card {
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--af-border);
  background: var(--af-surface);
  transition: border-color 140ms ease, box-shadow 140ms ease;
}
.dsh-af-media-card[data-drag="1"] {
  border-color: var(--af-accent);
  box-shadow: 0 0 0 2px var(--af-accent-soft);
}
.dsh-af-preview-wrap {
  position: relative;
  background: #090a0c;
}
.dsh-asciify-panel[data-light="1"] .dsh-af-preview-wrap {
  background: #f7f8fa;
}
.dsh-af-preview {
  display: block;
  width: 100%;
  height: 162px;
}
.dsh-af-badge {
  position: absolute;
  left: 8px;
  bottom: 8px;
  font-family: 'JetBrains Mono', ui-monospace, Consolas, monospace;
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  padding: 2px 7px;
  border-radius: 5px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(12, 13, 16, 0.78);
  color: #cfd4de;
  backdrop-filter: blur(6px);
  pointer-events: none;
}
.dsh-asciify-panel[data-light="1"] .dsh-af-badge {
  border-color: rgba(15, 20, 30, 0.08);
  background: rgba(255, 255, 255, 0.84);
  color: #3a404c;
}
.dsh-af-filebar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  border-top: 1px solid var(--af-divider);
  background: var(--af-bg);
}
.dsh-af-filename {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  color: var(--af-text-2);
}
.dsh-af-filename[data-has="1"] {
  color: var(--af-text);
  font-weight: 480;
}
.dsh-af-upload-btn {
  flex-shrink: 0;
  height: 24px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid var(--af-border);
  background: var(--af-elevated);
  color: var(--af-text);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease;
}
.dsh-af-upload-btn:hover {
  border-color: rgba(255, 255, 255, 0.16);
  background: var(--af-hover);
}
.dsh-asciify-panel[data-light="1"] .dsh-af-upload-btn:hover {
  border-color: rgba(15, 20, 30, 0.2);
}

.dsh-af-tip {
  font-size: 11px;
  line-height: 1.5;
  color: var(--af-text-3);
  margin: -3px 1px 0;
}

.dsh-af-group {
  border-radius: 8px;
  border: 1px solid var(--af-divider);
  background: var(--af-card);
  overflow: hidden;
}
.dsh-af-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 38px;
  padding: 6px 11px;
  box-sizing: border-box;
}
.dsh-af-row + .dsh-af-row {
  border-top: 1px solid var(--af-divider);
}
.dsh-af-row[hidden] {
  display: none;
}
.dsh-af-row-meta {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.dsh-af-label {
  font-size: 12px;
  font-weight: 480;
  color: var(--af-text);
  white-space: nowrap;
}
.dsh-af-sub {
  font-size: 10.5px;
  color: var(--af-text-3);
  white-space: nowrap;
}
.dsh-af-num {
  min-width: 24px;
  text-align: right;
  font-family: 'JetBrains Mono', ui-monospace, Consolas, monospace;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  color: var(--af-text-2);
}

.dsh-af-mini-seg {
  display: inline-flex;
  align-items: center;
  gap: 1px;
  padding: 2px;
  border-radius: 6px;
  background: var(--af-surface);
  border: 1px solid var(--af-divider);
}
.dsh-af-mini-seg button {
  height: 22px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 4.5px;
  background: transparent;
  color: var(--af-text-2);
  font-size: 11.5px;
  font-weight: 480;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
}
.dsh-af-mini-seg button:hover:not([data-active="1"]) {
  color: var(--af-text);
}
.dsh-af-mini-seg button[data-active="1"] {
  background: var(--af-elevated);
  border-color: var(--af-border);
  color: var(--af-text);
}

.dsh-af-switch {
  position: relative;
  flex-shrink: 0;
  width: 30px;
  height: 17px;
  padding: 0;
  border-radius: 999px;
  border: 1px solid var(--af-border);
  background: var(--af-surface);
  cursor: pointer;
  transition: background-color 160ms ease, border-color 160ms ease, opacity 160ms ease;
}
.dsh-af-switch::after {
  content: '';
  position: absolute;
  top: 1px;
  left: 1px;
  width: 13px;
  height: 13px;
  border-radius: 999px;
  background: var(--af-text-2);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
  transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), background-color 160ms ease;
}
.dsh-af-switch[data-active="1"] {
  background: var(--af-accent);
  border-color: transparent;
}
.dsh-af-switch[data-active="1"]::after {
  transform: translateX(13px);
  background: #ffffff;
}
.dsh-af-switch:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.dsh-af-range {
  -webkit-appearance: none;
  appearance: none;
  flex: 1;
  min-width: 80px;
  height: 18px;
  background: transparent;
  cursor: pointer;
  margin: 0;
}
.dsh-af-range::-webkit-slider-runnable-track {
  height: 2px;
  border-radius: 999px;
  background: linear-gradient(
    to right,
    var(--af-accent) 0%,
    var(--af-accent) var(--af-pct, 40%),
    var(--af-track) var(--af-pct, 40%),
    var(--af-track) 100%
  );
}
.dsh-af-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 12px;
  height: 12px;
  margin-top: -5px;
  border-radius: 999px;
  background: #f4f5f7;
  border: 1px solid rgba(0, 0, 0, 0.25);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.45);
  transition: transform 120ms ease;
}
.dsh-af-range:hover::-webkit-slider-thumb {
  transform: scale(1.12);
}
.dsh-asciify-panel[data-light="1"] .dsh-af-range::-webkit-slider-thumb {
  background: #ffffff;
  border-color: rgba(15, 20, 30, 0.24);
  box-shadow: 0 1px 3px rgba(15, 20, 30, 0.2);
}

.dsh-af-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-top: 1px solid var(--af-divider);
  background: var(--af-surface);
}
.dsh-af-status {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--af-text-3);
}
.dsh-af-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.dsh-af-btn {
  height: 28px;
  padding: 0 11px;
  border-radius: 6px;
  border: 1px solid var(--af-border);
  background: transparent;
  color: var(--af-text-2);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease, opacity 140ms ease;
}
.dsh-af-btn:hover:not(:disabled) {
  background: var(--af-hover);
  color: var(--af-text);
}
.dsh-af-btn-danger:hover:not(:disabled) {
  color: var(--af-danger);
  border-color: rgba(240, 106, 106, 0.35);
}
.dsh-af-btn-primary {
  background: var(--af-primary-bg);
  color: var(--af-primary-fg);
  border-color: transparent;
  font-weight: 560;
}
.dsh-af-btn-primary:hover:not(:disabled) {
  background: var(--af-primary-bg);
  color: var(--af-primary-fg);
  opacity: 0.9;
}
.dsh-af-btn:disabled {
  opacity: 0.36;
  cursor: not-allowed;
}

@media (prefers-reduced-motion: reduce) {
  .dsh-asciify-fab,
  .dsh-asciify-panel * {
    transition: none !important;
  }
}
`;

export interface ConfigPopoverCallbacks {
  readonly getMode: () => PluginBackgroundMode;
  readonly getSavedAsset: () => BakedCustomAsset | null;
  readonly isLight: () => boolean;
  readonly onModeChange: (mode: PluginBackgroundMode) => void;
  readonly onSaveAsset: (asset: BakedCustomAsset) => Promise<void>;
  readonly onClearAsset: () => Promise<void>;
  readonly onClose?: () => void;
}

const MATTING_MODES: ReadonlyArray<{ id: CustomMattingMode; label: string }> = [
  { id: 'auto', label: '自动' },
  { id: 'chroma', label: '绿幕' },
  { id: 'eyedropper', label: '吸色' },
  { id: 'none', label: '关闭' },
];

function syncRangePct(input: HTMLInputElement): void {
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const val = Number(input.value || 0);
  const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
  input.style.setProperty('--af-pct', `${Math.max(0, Math.min(100, pct)).toFixed(1)}%`);
}

function createCloseSvg(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('viewBox', '0 0 14 14');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', 'M3.5 3.5L10.5 10.5M10.5 3.5L3.5 10.5');
  p.setAttribute('stroke', 'currentColor');
  p.setAttribute('stroke-width', '1.4');
  p.setAttribute('stroke-linecap', 'round');
  svg.appendChild(p);
  return svg;
}

/**
 * Linear 风格极简现代配置弹层（零 React 依赖，遵循 Web Interface Guidelines 无障碍与交互规范）：
 * - 互斥切换「地球 / 月球」与「自定义动画」
 * - 一体化媒体预览卡片（支持拖拽与点击更换），结构化细线设置项
 * - 星空顶背景与星尘汇聚采用独立开关，保存后立即释放临时 RGB 缓冲
 */
export class AsciifyConfigPopover {
  private readonly cb: ConfigPopoverCallbacks;
  private backdrop: HTMLDivElement | null = null;
  private previewCanvas: HTMLCanvasElement | null = null;
  private previewRect = { drawX: 0, drawY: 0, drawW: 1, drawH: 1 };
  private statusEl: HTMLDivElement | null = null;
  private badgeEl: HTMLDivElement | null = null;
  private fileNameEl: HTMLSpanElement | null = null;
  private uploadBtn: HTMLButtonElement | null = null;
  private saveBtn: HTMLButtonElement | null = null;
  private customBody: HTMLDivElement | null = null;
  private celestialNote: HTMLDivElement | null = null;
  private footerEl: HTMLDivElement | null = null;
  private trimRow: HTMLDivElement | null = null;
  private trimStartInput: HTMLInputElement | null = null;
  private trimStartVal: HTMLSpanElement | null = null;

  private mode: PluginBackgroundMode = 'celestial';
  private config: CustomPlaybackConfig = cloneConfig(DEFAULT_CUSTOM_CONFIG);
  private pendingFile: File | null = null;
  private probeInfo: MediaProbeInfo | null = null;
  private decodedClip: DecodedMediaClip | null = null;
  private decodeAbort: AbortController | null = null;
  private previewTimer: number | null = null;
  private previewIdx = 0;
  private busy = false;

  constructor(callbacks: ConfigPopoverCallbacks) {
    this.cb = callbacks;
  }

  get isOpen(): boolean {
    return this.backdrop !== null;
  }

  open(): void {
    if (this.backdrop) return;
    this.mode = this.cb.getMode();
    const saved = this.cb.getSavedAsset();
    this.config = cloneConfig(saved?.config ?? DEFAULT_CUSTOM_CONFIG);

    const light = this.cb.isLight();
    const backdrop = document.createElement('div');
    backdrop.className = 'dsh-asciify-backdrop';
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) this.close();
    });

    const panel = document.createElement('div');
    panel.className = 'dsh-asciify-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'dsh-af-dialog-title');
    panel.dataset.light = light ? '1' : '0';
    panel.addEventListener('click', (e) => e.stopPropagation());

    // 1. 顶部标题栏
    const head = document.createElement('div');
    head.className = 'dsh-af-head';
    const titleWrap = document.createElement('div');
    titleWrap.className = 'dsh-af-title-wrap';
    const title = document.createElement('h2');
    title.id = 'dsh-af-dialog-title';
    title.className = 'dsh-af-title';
    title.textContent = '空态背景';
    const brand = document.createElement('span');
    brand.className = 'dsh-af-brand';
    brand.setAttribute('translate', 'no');
    brand.textContent = 'DSH Asciify';
    titleWrap.append(title, brand);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'dsh-af-close';
    closeBtn.setAttribute('aria-label', '关闭设置');
    closeBtn.append(createCloseSvg());
    closeBtn.addEventListener('click', () => this.close());
    head.append(titleWrap, closeBtn);

    // 2. 内容主体
    const body = document.createElement('div');
    body.className = 'dsh-af-body';

    // 模式切换分段器
    const seg = document.createElement('div');
    seg.className = 'dsh-af-seg';
    seg.setAttribute('role', 'tablist');
    seg.setAttribute('aria-label', '空态背景模式');
    const btnCelestial = document.createElement('button');
    btnCelestial.type = 'button';
    btnCelestial.setAttribute('role', 'tab');
    btnCelestial.textContent = '地球 / 月球';
    const btnCustom = document.createElement('button');
    btnCustom.type = 'button';
    btnCustom.setAttribute('role', 'tab');
    btnCustom.textContent = '自定义动画';
    seg.append(btnCelestial, btnCustom);

    // 星体模式精简说明
    const celestialNote = document.createElement('div');
    celestialNote.className = 'dsh-af-celestial-note';
    const noteHeading = document.createElement('strong');
    noteHeading.textContent = '星空顶 · 拟真地球与月球';
    const noteBody = document.createElement('span');
    noteBody.textContent = '点击地球或月球本体平滑切换近景与高空巡航；发送消息后自动释放显存。';
    celestialNote.append(noteHeading, noteBody);
    this.celestialNote = celestialNote;

    // 自定义动画主体区
    const customBody = document.createElement('div');
    customBody.style.display = 'flex';
    customBody.style.flexDirection = 'column';
    customBody.style.gap = '10px';
    this.customBody = customBody;

    // 隐藏文件选择器
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'video/mp4,video/webm,image/gif,.mp4,.webm,.gif';
    fileInput.hidden = true;
    fileInput.setAttribute('aria-label', '上传自定义 MP4 或 GIF 素材');
    fileInput.addEventListener('change', () => {
      const f = fileInput.files?.[0];
      if (f) void this.handleFileSelected(f);
      fileInput.value = '';
    });

    // 一体化媒体预览卡片（支持直接拖入替换）
    const mediaCard = document.createElement('div');
    mediaCard.className = 'dsh-af-media-card';
    mediaCard.addEventListener('dragover', (e) => {
      e.preventDefault();
      mediaCard.dataset.drag = '1';
    });
    mediaCard.addEventListener('dragleave', (e) => {
      if (!mediaCard.contains(e.relatedTarget as Node | null)) {
        mediaCard.dataset.drag = '0';
      }
    });
    mediaCard.addEventListener('drop', (e) => {
      e.preventDefault();
      mediaCard.dataset.drag = '0';
      const f = e.dataTransfer?.files?.[0];
      if (f) void this.handleFileSelected(f);
    });

    const previewWrap = document.createElement('div');
    previewWrap.className = 'dsh-af-preview-wrap';
    const previewCanvas = document.createElement('canvas');
    previewCanvas.className = 'dsh-af-preview';
    previewCanvas.addEventListener('click', (e) => this.handlePreviewClick(e));
    const badgeEl = document.createElement('div');
    badgeEl.className = 'dsh-af-badge';
    badgeEl.textContent = saved
      ? `${saved.width}×${saved.height} · ${(saved.byteLength / 1024 / 1024).toFixed(2)}\u00A0MB`
      : '暂无素材';
    previewWrap.append(previewCanvas, badgeEl);
    this.previewCanvas = previewCanvas;
    this.badgeEl = badgeEl;

    const fileBar = document.createElement('div');
    fileBar.className = 'dsh-af-filebar';
    const fileNameEl = document.createElement('span');
    fileNameEl.className = 'dsh-af-filename';
    fileNameEl.dataset.has = saved ? '1' : '0';
    fileNameEl.title = saved ? saved.name : '';
    fileNameEl.textContent = saved ? saved.name : '拖入或选择 MP4 / GIF';
    this.fileNameEl = fileNameEl;

    const uploadBtn = document.createElement('button');
    uploadBtn.type = 'button';
    uploadBtn.className = 'dsh-af-upload-btn';
    uploadBtn.textContent = saved ? '更换' : '选择文件';
    uploadBtn.addEventListener('click', () => fileInput.click());
    this.uploadBtn = uploadBtn;

    fileBar.append(fileNameEl, uploadBtn);
    mediaCard.append(previewWrap, fileBar);

    const tipEl = document.createElement('div');
    tipEl.className = 'dsh-af-tip';
    tipEl.textContent =
      '建议单一主体 + 纯色 / 绿幕 / 透明底素材；复杂实景可先用 unscreen.com 或让 AI 用 RobustVideoMatting / rembg 预抠。';

    // 结构化属性分组卡片（Linear 1px 细线分隔）
    const group = document.createElement('div');
    group.className = 'dsh-af-group';

    // 条件行：超长视频截取起点
    const trimRow = document.createElement('div');
    trimRow.className = 'dsh-af-row';
    trimRow.hidden = true;
    const trimLbl = document.createElement('label');
    trimLbl.className = 'dsh-af-label';
    trimLbl.htmlFor = 'dsh-af-trim';
    trimLbl.textContent = '截取起点';
    const trimStartInput = document.createElement('input');
    trimStartInput.id = 'dsh-af-trim';
    trimStartInput.type = 'range';
    trimStartInput.className = 'dsh-af-range';
    trimStartInput.min = '0';
    trimStartInput.max = '10';
    trimStartInput.step = '0.2';
    trimStartInput.value = String(this.config.clipStartSec);
    syncRangePct(trimStartInput);
    const trimStartVal = document.createElement('span');
    trimStartVal.className = 'dsh-af-num';
    trimStartVal.textContent = `${this.config.clipStartSec.toFixed(1)}s`;
    trimStartInput.addEventListener('input', () => {
      this.config.clipStartSec = Number(trimStartInput.value);
      syncRangePct(trimStartInput);
      const dur = this.probeInfo?.durationSec;
      trimStartVal.textContent = dur ? `${this.config.clipStartSec.toFixed(1)}s` : `${this.config.clipStartSec.toFixed(1)}s`;
    });
    trimStartInput.addEventListener('change', () => {
      void this.redecodeCurrentClip();
    });
    trimRow.append(trimLbl, trimStartInput, trimStartVal);
    this.trimRow = trimRow;
    this.trimStartInput = trimStartInput;
    this.trimStartVal = trimStartVal;

    // 行 1：画面风格
    const styleRow = document.createElement('div');
    styleRow.className = 'dsh-af-row';
    const styleLbl = document.createElement('span');
    styleLbl.className = 'dsh-af-label';
    styleLbl.textContent = '画面风格';
    const styleSeg = document.createElement('div');
    styleSeg.className = 'dsh-af-mini-seg';
    const styleEntries: ReadonlyArray<{ id: CustomRenderStyle; label: string }> = [
      { id: 'ascii', label: 'ASCII 字符' },
      { id: 'dot-matrix', label: '细腻点阵' },
    ];
    const styleBtns: HTMLButtonElement[] = [];
    for (const s of styleEntries) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = s.label;
      b.dataset.active = this.config.style === s.id ? '1' : '0';
      b.setAttribute('aria-pressed', this.config.style === s.id ? 'true' : 'false');
      b.addEventListener('click', () => {
        this.config.style = s.id;
        styleBtns.forEach((x) => {
          const on = x === b;
          x.dataset.active = on ? '1' : '0';
          x.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        this.drawPreviewFrame();
      });
      styleBtns.push(b);
      styleSeg.append(b);
    }
    styleRow.append(styleLbl, styleSeg);

    // 行 2：智能抠像
    const matteRow = document.createElement('div');
    matteRow.className = 'dsh-af-row';
    const matteLbl = document.createElement('span');
    matteLbl.className = 'dsh-af-label';
    matteLbl.textContent = '智能抠像';
    const matteSeg = document.createElement('div');
    matteSeg.className = 'dsh-af-mini-seg';
    const matteBtns: HTMLButtonElement[] = [];
    for (const m of MATTING_MODES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = m.label;
      b.dataset.active = this.config.matting.mode === m.id ? '1' : '0';
      b.setAttribute('aria-pressed', this.config.matting.mode === m.id ? 'true' : 'false');
      b.addEventListener('click', () => {
        this.config.matting.mode = m.id;
        matteBtns.forEach((x) => {
          const on = x === b;
          x.dataset.active = on ? '1' : '0';
          x.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        if (this.previewCanvas) {
          this.previewCanvas.style.cursor = m.id === 'eyedropper' ? 'crosshair' : 'default';
        }
        this.setStatus(m.id === 'eyedropper' ? '点击预览图中背景区域吸取颜色' : '');
        this.drawPreviewFrame();
      });
      matteBtns.push(b);
      matteSeg.append(b);
    }
    matteRow.append(matteLbl, matteSeg);

    // 行 3：抠像强度（自定义极细线性滑块）
    const tolRow = document.createElement('div');
    tolRow.className = 'dsh-af-row';
    const tolLbl = document.createElement('label');
    tolLbl.className = 'dsh-af-label';
    tolLbl.htmlFor = 'dsh-af-tol';
    tolLbl.textContent = '抠像强度';
    const tolInput = document.createElement('input');
    tolInput.id = 'dsh-af-tol';
    tolInput.type = 'range';
    tolInput.className = 'dsh-af-range';
    tolInput.min = '0';
    tolInput.max = '100';
    tolInput.step = '1';
    tolInput.value = String(this.config.matting.tolerance);
    syncRangePct(tolInput);
    const tolVal = document.createElement('span');
    tolVal.className = 'dsh-af-num';
    tolVal.textContent = String(this.config.matting.tolerance);
    tolInput.addEventListener('input', () => {
      this.config.matting.tolerance = Number(tolInput.value);
      syncRangePct(tolInput);
      tolVal.textContent = tolInput.value;
      this.drawPreviewFrame();
    });
    tolRow.append(tolLbl, tolInput, tolVal);

    // 行 4：零散星空（星空顶背景开关，默认开启）
    const starRow = document.createElement('div');
    starRow.className = 'dsh-af-row';
    const starMeta = document.createElement('div');
    starMeta.className = 'dsh-af-row-meta';
    const starLbl = document.createElement('label');
    starLbl.className = 'dsh-af-label';
    starLbl.htmlFor = 'dsh-af-starfield';
    starLbl.textContent = '星空顶背景';
    const starSub = document.createElement('span');
    starSub.className = 'dsh-af-sub';
    starSub.textContent = '静默时柔和微光呼吸，播放时隐入纯黑';
    starMeta.append(starLbl, starSub);

    const starSwitch = document.createElement('button');
    starSwitch.id = 'dsh-af-starfield';
    starSwitch.type = 'button';
    starSwitch.className = 'dsh-af-switch';
    starSwitch.setAttribute('role', 'switch');
    starSwitch.setAttribute('aria-label', '零散星空');
    starRow.append(starMeta, starSwitch);

    // 行 5：星尘汇聚（可选开关，默认关闭，依赖星空顶背景）
    const gatherRow = document.createElement('div');
    gatherRow.className = 'dsh-af-row';
    const gatherMeta = document.createElement('div');
    gatherMeta.className = 'dsh-af-row-meta';
    const gatherLbl = document.createElement('label');
    gatherLbl.className = 'dsh-af-label';
    gatherLbl.htmlFor = 'dsh-af-gather';
    gatherLbl.textContent = '星尘汇聚';
    const gatherSub = document.createElement('span');
    gatherSub.className = 'dsh-af-sub';
    gatherSub.textContent = '四面汇聚成形，由外向内散回星空';
    gatherMeta.append(gatherLbl, gatherSub);

    const gatherSwitch = document.createElement('button');
    gatherSwitch.id = 'dsh-af-gather';
    gatherSwitch.type = 'button';
    gatherSwitch.className = 'dsh-af-switch';
    gatherSwitch.setAttribute('role', 'switch');
    gatherSwitch.setAttribute('aria-label', '星尘汇聚');
    gatherRow.append(gatherMeta, gatherSwitch);

    const syncSwitches = () => {
      const starOn = Boolean(this.config.starfieldBg);
      if (!starOn) this.config.starGatherEffect = false;
      const gatherOn = Boolean(this.config.starGatherEffect);
      starSwitch.dataset.active = starOn ? '1' : '0';
      starSwitch.setAttribute('aria-checked', starOn ? 'true' : 'false');
      gatherSwitch.disabled = !starOn;
      gatherSwitch.dataset.active = gatherOn ? '1' : '0';
      gatherSwitch.setAttribute('aria-checked', gatherOn ? 'true' : 'false');
      gatherMeta.style.opacity = starOn ? '1' : '0.45';
    };
    starSwitch.addEventListener('click', () => {
      this.config.starfieldBg = !this.config.starfieldBg;
      syncSwitches();
    });
    gatherSwitch.addEventListener('click', () => {
      if (!this.config.starfieldBg) return;
      this.config.starGatherEffect = !this.config.starGatherEffect;
      syncSwitches();
    });
    syncSwitches();

    group.append(trimRow, styleRow, matteRow, tolRow, starRow, gatherRow);
    customBody.append(fileInput, mediaCard, tipEl, group);

    body.append(seg, celestialNote, customBody);

    // 3. 底部操作栏
    const foot = document.createElement('div');
    foot.className = 'dsh-af-foot';
    this.footerEl = foot;

    const statusEl = document.createElement('div');
    statusEl.className = 'dsh-af-status';
    statusEl.setAttribute('aria-live', 'polite');
    this.statusEl = statusEl;

    const actions = document.createElement('div');
    actions.className = 'dsh-af-actions';
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'dsh-af-btn dsh-af-btn-danger';
    clearBtn.textContent = '清空';
    clearBtn.hidden = !saved;
    clearBtn.addEventListener('click', async () => {
      await this.cb.onClearAsset();
      this.pendingFile = null;
      this.decodedClip = null;
      clearBtn.hidden = true;
      if (this.fileNameEl) {
        this.fileNameEl.dataset.has = '0';
        this.fileNameEl.title = '';
        this.fileNameEl.textContent = '拖入或选择 MP4 / GIF';
      }
      if (this.uploadBtn) this.uploadBtn.textContent = '选择文件';
      if (this.saveBtn) this.saveBtn.disabled = true;
      this.setStatus('已清空素材');
      this.drawPreviewFrame();
    });

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'dsh-af-btn dsh-af-btn-primary';
    saveBtn.textContent = '应用并预览';
    saveBtn.disabled = !saved && !this.decodedClip;
    saveBtn.addEventListener('click', () => void this.handleApply());
    this.saveBtn = saveBtn;

    actions.append(clearBtn, saveBtn);
    foot.append(statusEl, actions);

    const syncModeButtons = () => {
      const isCustom = this.mode === 'custom';
      btnCelestial.dataset.active = isCustom ? '0' : '1';
      btnCelestial.setAttribute('aria-selected', isCustom ? 'false' : 'true');
      btnCustom.dataset.active = isCustom ? '1' : '0';
      btnCustom.setAttribute('aria-selected', isCustom ? 'true' : 'false');
      if (this.customBody) this.customBody.style.display = isCustom ? 'flex' : 'none';
      if (this.celestialNote) this.celestialNote.style.display = isCustom ? 'none' : 'block';
      if (this.footerEl) this.footerEl.style.display = isCustom ? 'flex' : 'none';
      if (isCustom) {
        this.startPreviewLoop();
        this.drawPreviewFrame();
      } else {
        this.stopPreviewLoop();
      }
    };

    btnCelestial.addEventListener('click', () => {
      this.mode = 'celestial';
      this.cb.onModeChange('celestial');
      syncModeButtons();
    });
    btnCustom.addEventListener('click', () => {
      this.mode = 'custom';
      this.cb.onModeChange('custom');
      syncModeButtons();
    });

    panel.append(head, body, foot);
    backdrop.append(panel);
    document.body.append(backdrop);
    this.backdrop = backdrop;

    window.addEventListener('keydown', this.onKeyDown);
    syncModeButtons();
  }

  close(): void {
    this.decodeAbort?.abort();
    this.decodeAbort = null;
    this.stopPreviewLoop();
    window.removeEventListener('keydown', this.onKeyDown);
    if (this.previewCanvas) {
      this.previewCanvas.width = 0;
      this.previewCanvas.height = 0;
    }
    disposePreviewScratch();
    this.backdrop?.remove();
    this.backdrop = null;
    this.previewCanvas = null;
    this.statusEl = null;
    this.badgeEl = null;
    this.fileNameEl = null;
    this.uploadBtn = null;
    this.saveBtn = null;
    this.customBody = null;
    this.celestialNote = null;
    this.footerEl = null;
    this.trimRow = null;
    this.trimStartInput = null;
    this.trimStartVal = null;
    this.pendingFile = null;
    this.probeInfo = null;
    this.decodedClip = null;
    this.cb.onClose?.();
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') this.close();
  };

  private setStatus(msg: string): void {
    if (this.statusEl) {
      this.statusEl.textContent = msg;
      this.statusEl.title = msg;
    }
  }

  private syncTrimRange(): void {
    if (!this.probeInfo || !this.trimRow || !this.trimStartInput || !this.trimStartVal) return;
    const dur = this.probeInfo.durationSec;
    if (dur > 6.2) {
      this.trimRow.hidden = false;
      const maxStart = Math.max(0, dur - this.config.clipDurationSec);
      this.trimStartInput.max = maxStart.toFixed(1);
      if (this.config.clipStartSec > maxStart) {
        this.config.clipStartSec = Number(maxStart.toFixed(1));
      }
      this.trimStartInput.value = String(this.config.clipStartSec);
      syncRangePct(this.trimStartInput);
      this.trimStartVal.textContent = `${this.config.clipStartSec.toFixed(1)}s`;
    } else {
      this.trimRow.hidden = true;
      this.config.clipStartSec = 0;
      this.config.clipDurationSec = Math.max(0.5, Math.min(6, dur));
    }
  }

  private async handleFileSelected(file: File): Promise<void> {
    this.decodeAbort?.abort();
    const ac = new AbortController();
    this.decodeAbort = ac;
    this.busy = true;
    if (this.saveBtn) this.saveBtn.disabled = true;
    this.setStatus(`正在读取 ${file.name}…`);

    try {
      const info = await probeCustomMedia(file, ac.signal);
      if (ac.signal.aborted) return;
      this.pendingFile = file;
      this.probeInfo = info;
      if (this.fileNameEl) {
        this.fileNameEl.dataset.has = '1';
        this.fileNameEl.title = file.name;
        this.fileNameEl.textContent = file.name;
      }
      if (this.uploadBtn) this.uploadBtn.textContent = '更换';
      this.config.clipDurationSec = Math.min(5, Math.max(0.5, info.durationSec));
      this.config.clipStartSec = 0;
      this.syncTrimRange();
      await this.redecodeCurrentClip();
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        this.setStatus((err as Error)?.message || '读取素材失败');
      }
    } finally {
      this.busy = false;
      if (this.saveBtn) this.saveBtn.disabled = !this.decodedClip && !this.cb.getSavedAsset();
    }
  }

  private async redecodeCurrentClip(): Promise<void> {
    if (!this.pendingFile) return;
    this.decodeAbort?.abort();
    const ac = new AbortController();
    this.decodeAbort = ac;
    this.busy = true;
    if (this.saveBtn) this.saveBtn.disabled = true;
    this.setStatus('正在抽帧并生成预览…');

    try {
      const clip = await decodeCustomMediaClip(this.pendingFile, {
        clipStartSec: this.config.clipStartSec,
        clipDurationSec: this.config.clipDurationSec,
        signal: ac.signal,
        onProgress: (cur, total) => {
          this.setStatus(`正在解码 ${cur}/${total} 帧…`);
        },
      });
      if (ac.signal.aborted) return;
      this.decodedClip = clip;
      this.previewIdx = 0;
      this.setStatus(`就绪 · ${clip.width}×${clip.height} · ${clip.frames.length} 帧`);
      this.drawPreviewFrame();
      this.startPreviewLoop();
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        this.setStatus((err as Error)?.message || '抽帧失败');
      }
    } finally {
      this.busy = false;
      if (this.saveBtn) this.saveBtn.disabled = !this.decodedClip && !this.cb.getSavedAsset();
    }
  }

  private handlePreviewClick(e: MouseEvent): void {
    if (this.config.matting.mode !== 'eyedropper' || !this.decodedClip || !this.previewCanvas) return;
    const rect = this.previewCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const { drawX, drawY, drawW, drawH } = this.previewRect;
    if (x < drawX || x > drawX + drawW || y < drawY || y > drawY + drawH) return;

    const frame = this.decodedClip.frames[this.previewIdx % this.decodedClip.frames.length];
    const sx = Math.min(frame.width - 1, Math.max(0, Math.floor(((x - drawX) / drawW) * frame.width)));
    const sy = Math.min(frame.height - 1, Math.max(0, Math.floor(((y - drawY) / drawH) * frame.height)));
    const p = (sy * frame.width + sx) * 4;
    const rgb: readonly [number, number, number] = [frame.rgba[p], frame.rgba[p + 1], frame.rgba[p + 2]];
    this.config.matting.pickedRgb = rgb;
    this.setStatus(`已吸色 RGB(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`);
    this.drawPreviewFrame();
  }

  private drawPreviewFrame(): void {
    if (!this.previewCanvas) return;
    const light = this.cb.isLight();

    if (this.decodedClip && this.decodedClip.frames.length > 0) {
      const f = this.decodedClip.frames[this.previewIdx % this.decodedClip.frames.length];
      const res = matteFrameRgba(f.rgba, f.width, f.height, this.config.matting);
      this.previewRect = renderMattingPreview2d(
        this.previewCanvas,
        res.rg,
        f.rgba,
        f.width,
        f.height,
        this.config.style,
        light,
        this.config.matting.mode === 'eyedropper'
      );
      if (this.badgeEl) {
        const stratLabel =
          res.strategy === 'native-alpha'
            ? '原生透明'
            : res.strategy === 'chroma-green'
              ? '专业绿幕'
              : res.strategy === 'chroma-blue'
                ? '专业蓝幕'
                : res.strategy === 'solid-backdrop'
                  ? '纯色抠像'
                  : res.strategy === 'none'
                    ? '原画柔边'
                    : '吸色抠像';
        this.badgeEl.textContent = `${stratLabel} · ${Math.round(res.fgRatio * 100)}%`;
      }
      return;
    }

    const saved = this.cb.getSavedAsset();
    if (saved && saved.frames.length > 0) {
      const rg = saved.frames[this.previewIdx % saved.frames.length];
      this.previewRect = renderMattingPreview2d(
        this.previewCanvas,
        rg,
        null,
        saved.width,
        saved.height,
        this.config.style,
        light,
        false
      );
      if (this.badgeEl) {
        this.badgeEl.textContent = `${saved.width}×${saved.height} · ${(saved.byteLength / 1024 / 1024).toFixed(2)}\u00A0MB`;
      }
      return;
    }

    // 空态极简预览画布
    const ctx = this.previewCanvas.getContext('2d')!;
    const cssW = this.previewCanvas.clientWidth || 346;
    const cssH = this.previewCanvas.clientHeight || 162;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.previewCanvas.width = Math.round(cssW * dpr);
    this.previewCanvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = light ? '#f7f8fa' : '#090a0c';
    ctx.fillRect(0, 0, cssW, cssH);
    ctx.fillStyle = light ? 'rgba(15, 20, 30, 0.065)' : 'rgba(255, 255, 255, 0.05)';
    for (let y = 7; y < cssH; y += 14) {
      for (let x = 7; x < cssW; x += 14) {
        ctx.fillRect(x, y, 1, 1);
      }
    }
    ctx.fillStyle = light ? 'rgba(18, 20, 24, 0.44)' : 'rgba(244, 245, 247, 0.36)';
    ctx.font = "12px 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('拖入 MP4 或 GIF 实时预览抠像效果', cssW * 0.5, cssH * 0.5);
  }

  private startPreviewLoop(): void {
    if (this.previewTimer !== null) return;
    this.previewTimer = window.setInterval(() => {
      if (document.hidden) return;
      const count = this.decodedClip?.frames.length ?? this.cb.getSavedAsset()?.frameCount ?? 0;
      if (count > 1) {
        this.previewIdx = (this.previewIdx + 1) % count;
        this.drawPreviewFrame();
      }
    }, 90);
  }

  private stopPreviewLoop(): void {
    if (this.previewTimer !== null) {
      clearInterval(this.previewTimer);
      this.previewTimer = null;
    }
  }

  private async handleApply(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    if (this.saveBtn) this.saveBtn.disabled = true;

    try {
      if (this.decodedClip) {
        this.setStatus('正在烘焙轻量帧并保存…');
        const baked = bakeCustomAsset(this.decodedClip, this.config);
        await this.cb.onSaveAsset(baked);
        this.cb.onModeChange('custom');
        this.close();
        return;
      }

      const saved = this.cb.getSavedAsset();
      if (saved) {
        const updated: BakedCustomAsset = {
          ...saved,
          config: cloneConfig(this.config),
        };
        await this.cb.onSaveAsset(updated);
        this.cb.onModeChange('custom');
        this.close();
      }
    } catch (err) {
      this.setStatus((err as Error)?.message || '保存失败');
    } finally {
      this.busy = false;
      if (this.saveBtn) this.saveBtn.disabled = false;
    }
  }
}

function cloneConfig(c: CustomPlaybackConfig): CustomPlaybackConfig {
  return {
    style: c.style,
    scale: c.scale,
    clipStartSec: c.clipStartSec,
    clipDurationSec: c.clipDurationSec,
    starfieldBg: c.starfieldBg ?? true,
    starGatherEffect: Boolean(c.starfieldBg ?? true) && Boolean(c.starGatherEffect),
    matting: {
      mode: c.matting.mode,
      tolerance: c.matting.tolerance,
      feather: c.matting.feather,
      pickedRgb: c.matting.pickedRgb ? [...c.matting.pickedRgb] : undefined,
    },
  };
}
