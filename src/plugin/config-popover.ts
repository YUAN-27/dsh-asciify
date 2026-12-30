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
  border-radius: 999px;
  border: 1px solid rgba(128, 128, 128, 0.24);
  background: rgba(18, 18, 22, 0.42);
  color: rgba(235, 238, 245, 0.85);
  backdrop-filter: blur(8px);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  opacity: 0.16;
  transition: opacity 200ms ease, transform 180ms ease, background 180ms ease;
  font-family: 'JetBrains Mono', Consolas, monospace;
  font-size: 12px;
  padding: 0;
  pointer-events: auto;
}
.dsh-asciify-fab:hover,
.dsh-asciify-fab:focus-visible,
.dsh-asciify-fab[data-open="1"] {
  opacity: 0.92;
  transform: scale(1.05);
}
.dsh-asciify-fab[data-light="1"] {
  background: rgba(255, 255, 255, 0.65);
  color: rgba(20, 22, 26, 0.82);
}

.dsh-asciify-backdrop {
  position: fixed;
  inset: 0;
  z-index: 9998;
  background: rgba(0, 0, 0, 0.18);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}
.dsh-asciify-panel {
  width: min(360px, calc(100vw - 32px));
  max-height: calc(100vh - 48px);
  overflow-y: auto;
  border-radius: 14px;
  padding: 14px 15px;
  box-sizing: border-box;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(18, 19, 22, 0.92);
  color: #e9ecf2;
  backdrop-filter: blur(18px);
  box-shadow: 0 20px 54px rgba(0, 0, 0, 0.48);
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
  font-size: 12.5px;
  line-height: 1.45;
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.dsh-asciify-panel[data-light="1"] {
  border-color: rgba(0, 0, 0, 0.1);
  background: rgba(250, 250, 252, 0.95);
  color: #16181d;
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.16);
}
.dsh-af-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.dsh-af-title {
  font-weight: 600;
  font-size: 13px;
  letter-spacing: 0.01em;
}
.dsh-af-close {
  border: none;
  background: transparent;
  color: inherit;
  opacity: 0.6;
  cursor: pointer;
  font-size: 16px;
  line-height: 1;
  padding: 2px 6px;
  border-radius: 6px;
}
.dsh-af-close:hover {
  opacity: 1;
  background: rgba(128, 128, 128, 0.16);
}
.dsh-af-seg {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  padding: 3px;
  border-radius: 9px;
  background: rgba(128, 128, 128, 0.14);
}
.dsh-af-seg button {
  border: none;
  background: transparent;
  color: inherit;
  opacity: 0.72;
  padding: 6px 8px;
  border-radius: 7px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
  transition: background 140ms ease, opacity 140ms ease;
}
.dsh-af-seg button[data-active="1"] {
  background: rgba(128, 128, 128, 0.28);
  opacity: 1;
}
.dsh-af-drop {
  border: 1px dashed rgba(128, 128, 128, 0.36);
  border-radius: 10px;
  padding: 12px 10px;
  text-align: center;
  cursor: pointer;
  transition: border-color 140ms ease, background 140ms ease;
  font-size: 12px;
  opacity: 0.88;
}
.dsh-af-drop:hover,
.dsh-af-drop[data-drag="1"] {
  border-color: rgba(128, 170, 255, 0.75);
  background: rgba(128, 170, 255, 0.08);
}
.dsh-af-preview-wrap {
  position: relative;
  border-radius: 10px;
  overflow: hidden;
  border: 1px solid rgba(128, 128, 128, 0.2);
}
.dsh-af-preview {
  display: block;
  width: 100%;
  height: 184px;
}
.dsh-af-badge {
  position: absolute;
  left: 8px;
  bottom: 6px;
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.56);
  color: #f0f2f6;
  pointer-events: none;
}
.dsh-af-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.dsh-af-label {
  font-size: 12px;
  opacity: 0.78;
  white-space: nowrap;
}
.dsh-af-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.dsh-af-pill {
  border: 1px solid rgba(128, 128, 128, 0.26);
  background: transparent;
  color: inherit;
  border-radius: 999px;
  padding: 3px 9px;
  font-size: 11.5px;
  cursor: pointer;
  opacity: 0.76;
}
.dsh-af-pill[data-active="1"] {
  background: rgba(128, 128, 128, 0.28);
  border-color: rgba(160, 180, 220, 0.55);
  opacity: 1;
}
.dsh-af-range {
  flex: 1;
  accent-color: #9bb4e8;
  cursor: pointer;
}
.dsh-af-tip {
  font-size: 11px;
  line-height: 1.45;
  opacity: 0.64;
  margin-top: -4px;
}
.dsh-af-status {
  font-size: 11.5px;
  opacity: 0.72;
  min-height: 16px;
}
.dsh-af-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 2px;
}
.dsh-af-btn {
  border: 1px solid rgba(128, 128, 128, 0.28);
  background: transparent;
  color: inherit;
  border-radius: 8px;
  padding: 6px 12px;
  font-size: 12px;
  cursor: pointer;
}
.dsh-af-btn-primary {
  background: rgba(235, 238, 245, 0.92);
  color: #111318;
  border-color: transparent;
  font-weight: 600;
}
.dsh-asciify-panel[data-light="1"] .dsh-af-btn-primary {
  background: #16181d;
  color: #f6f7fa;
}
.dsh-af-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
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

/**
 * 极简毛玻璃配置浮层（零 React 依赖，宿主插件与本地预览复用同一套代码）：
 * - 互斥切换「地球 / 月球」与「自定义动画」
 * - 拖入 MP4 / GIF 即刻实时 ASCII / 点阵抠像预览
 * - 支持吸色点击取背景、超长视频 3~6s 精华截取、保存后自动释放全部临时 RGB 缓冲
 */
export class AsciifyConfigPopover {
  private readonly cb: ConfigPopoverCallbacks;
  private backdrop: HTMLDivElement | null = null;
  private previewCanvas: HTMLCanvasElement | null = null;
  private previewRect = { drawX: 0, drawY: 0, drawW: 1, drawH: 1 };
  private statusEl: HTMLDivElement | null = null;
  private badgeEl: HTMLDivElement | null = null;
  private saveBtn: HTMLButtonElement | null = null;
  private customBody: HTMLDivElement | null = null;
  private trimSection: HTMLDivElement | null = null;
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
    panel.dataset.light = light ? '1' : '0';
    panel.addEventListener('click', (e) => e.stopPropagation());

    // 标题栏
    const head = document.createElement('div');
    head.className = 'dsh-af-head';
    const title = document.createElement('div');
    title.className = 'dsh-af-title';
    title.textContent = 'DSH Asciify 空态背景';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'dsh-af-close';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => this.close());
    head.append(title, closeBtn);

    // 模式互斥切换
    const seg = document.createElement('div');
    seg.className = 'dsh-af-seg';
    const btnCelestial = document.createElement('button');
    btnCelestial.type = 'button';
    btnCelestial.textContent = '地球 / 月球';
    const btnCustom = document.createElement('button');
    btnCustom.type = 'button';
    btnCustom.textContent = '自定义动画';
    seg.append(btnCelestial, btnCustom);

    const syncModeButtons = () => {
      btnCelestial.dataset.active = this.mode === 'celestial' ? '1' : '0';
      btnCustom.dataset.active = this.mode === 'custom' ? '1' : '0';
      if (this.customBody) {
        this.customBody.style.display = this.mode === 'custom' ? 'flex' : 'none';
      }
      if (this.mode === 'custom') {
        this.startPreviewLoop();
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

    // 自定义动画主体区
    const customBody = document.createElement('div');
    customBody.style.display = 'flex';
    customBody.style.flexDirection = 'column';
    customBody.style.gap = '10px';
    this.customBody = customBody;

    // 文件选择 / 拖拽区
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'video/mp4,video/webm,image/gif,.mp4,.webm,.gif';
    fileInput.hidden = true;
    fileInput.addEventListener('change', () => {
      const f = fileInput.files?.[0];
      if (f) void this.handleFileSelected(f);
      fileInput.value = '';
    });

    const dropZone = document.createElement('div');
    dropZone.className = 'dsh-af-drop';
    dropZone.textContent = saved
      ? `当前素材：${saved.name}（点击或拖入新 MP4 / GIF 替换）`
      : '点击或拖入 MP4 / GIF（自动抠像并烘焙为轻量帧）';
    dropZone.addEventListener('click', () => fileInput.click());
    dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropZone.dataset.drag = '1';
    });
    dropZone.addEventListener('dragleave', () => {
      dropZone.dataset.drag = '0';
    });
    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.dataset.drag = '0';
      const f = e.dataTransfer?.files?.[0];
      if (f) void this.handleFileSelected(f);
    });

    const tipEl = document.createElement('div');
    tipEl.className = 'dsh-af-tip';
    tipEl.textContent =
      '建议上传单一主体 + 纯色 / 绿幕 / 透明底素材；复杂实景可先用 unscreen.com 或让 AI 用 RobustVideoMatting / rembg 预抠绿幕。';

    // 实时预览画布
    const previewWrap = document.createElement('div');
    previewWrap.className = 'dsh-af-preview-wrap';
    const previewCanvas = document.createElement('canvas');
    previewCanvas.className = 'dsh-af-preview';
    previewCanvas.addEventListener('click', (e) => this.handlePreviewClick(e));
    const badgeEl = document.createElement('div');
    badgeEl.className = 'dsh-af-badge';
    badgeEl.textContent = saved ? `${saved.width}×${saved.height} · ${(saved.byteLength / 1024 / 1024).toFixed(2)} MB` : '暂无素材';
    previewWrap.append(previewCanvas, badgeEl);
    this.previewCanvas = previewCanvas;
    this.badgeEl = badgeEl;

    // 超长视频精华截取条（仅源时长 > 6.2s 时显示）
    const trimSection = document.createElement('div');
    trimSection.style.display = 'none';
    trimSection.style.flexDirection = 'column';
    trimSection.style.gap = '6px';
    this.trimSection = trimSection;

    const trimRow1 = document.createElement('div');
    trimRow1.className = 'dsh-af-row';
    const trimLbl = document.createElement('span');
    trimLbl.className = 'dsh-af-label';
    trimLbl.textContent = '截取起点';
    const trimStartInput = document.createElement('input');
    trimStartInput.type = 'range';
    trimStartInput.className = 'dsh-af-range';
    trimStartInput.min = '0';
    trimStartInput.max = '10';
    trimStartInput.step = '0.2';
    trimStartInput.value = String(this.config.clipStartSec);
    const trimStartVal = document.createElement('span');
    trimStartVal.className = 'dsh-af-label';
    trimStartVal.textContent = `${this.config.clipStartSec.toFixed(1)}s`;
    trimStartInput.addEventListener('input', () => {
      this.config.clipStartSec = Number(trimStartInput.value);
      trimStartVal.textContent = `${this.config.clipStartSec.toFixed(1)}s`;
    });
    trimStartInput.addEventListener('change', () => {
      void this.redecodeCurrentClip();
    });
    trimRow1.append(trimLbl, trimStartInput, trimStartVal);
    this.trimStartInput = trimStartInput;
    this.trimStartVal = trimStartVal;
    trimSection.append(trimRow1);

    // 渲染风格切换（ASCII / 细腻点阵）
    const styleRow = document.createElement('div');
    styleRow.className = 'dsh-af-row';
    const styleLbl = document.createElement('span');
    styleLbl.className = 'dsh-af-label';
    styleLbl.textContent = '画面风格';
    const stylePills = document.createElement('div');
    stylePills.className = 'dsh-af-pills';
    const styleEntries: ReadonlyArray<{ id: CustomRenderStyle; label: string }> = [
      { id: 'ascii', label: 'ASCII 字符' },
      { id: 'dot-matrix', label: '细腻点阵' },
    ];
    const styleBtns: HTMLButtonElement[] = [];
    for (const s of styleEntries) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dsh-af-pill';
      b.textContent = s.label;
      b.dataset.active = this.config.style === s.id ? '1' : '0';
      b.addEventListener('click', () => {
        this.config.style = s.id;
        styleBtns.forEach((x) => {
          x.dataset.active = x === b ? '1' : '0';
        });
        this.drawPreviewFrame();
      });
      styleBtns.push(b);
      stylePills.append(b);
    }
    styleRow.append(styleLbl, stylePills);

    // 抠像模式选择
    const matteRow = document.createElement('div');
    matteRow.className = 'dsh-af-row';
    const matteLbl = document.createElement('span');
    matteLbl.className = 'dsh-af-label';
    matteLbl.textContent = '智能抠像';
    const mattePills = document.createElement('div');
    mattePills.className = 'dsh-af-pills';
    const matteBtns: HTMLButtonElement[] = [];
    for (const m of MATTING_MODES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dsh-af-pill';
      b.textContent = m.label;
      b.dataset.active = this.config.matting.mode === m.id ? '1' : '0';
      b.addEventListener('click', () => {
        this.config.matting.mode = m.id;
        matteBtns.forEach((x) => {
          x.dataset.active = x === b ? '1' : '0';
        });
        if (this.previewCanvas) {
          this.previewCanvas.style.cursor = m.id === 'eyedropper' ? 'crosshair' : 'default';
        }
        if (m.id === 'eyedropper') {
          this.setStatus('在上方预览图中点击任意背景位置吸取颜色');
        } else {
          this.setStatus('');
        }
        this.drawPreviewFrame();
      });
      matteBtns.push(b);
      mattePills.append(b);
    }
    matteRow.append(matteLbl, mattePills);

    // 抠像强度滑块
    const tolRow = document.createElement('div');
    tolRow.className = 'dsh-af-row';
    const tolLbl = document.createElement('span');
    tolLbl.className = 'dsh-af-label';
    tolLbl.textContent = '抠像强度';
    const tolInput = document.createElement('input');
    tolInput.type = 'range';
    tolInput.className = 'dsh-af-range';
    tolInput.min = '0';
    tolInput.max = '100';
    tolInput.step = '1';
    tolInput.value = String(this.config.matting.tolerance);
    const tolVal = document.createElement('span');
    tolVal.className = 'dsh-af-label';
    tolVal.textContent = String(this.config.matting.tolerance);
    tolInput.addEventListener('input', () => {
      this.config.matting.tolerance = Number(tolInput.value);
      tolVal.textContent = tolInput.value;
      this.drawPreviewFrame();
    });
    tolRow.append(tolLbl, tolInput, tolVal);

    const statusEl = document.createElement('div');
    statusEl.className = 'dsh-af-status';
    this.statusEl = statusEl;

    // 底部按钮
    const actions = document.createElement('div');
    actions.className = 'dsh-af-actions';
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'dsh-af-btn';
    clearBtn.textContent = '清空素材';
    clearBtn.style.display = saved ? '' : 'none';
    clearBtn.addEventListener('click', async () => {
      await this.cb.onClearAsset();
      this.pendingFile = null;
      this.decodedClip = null;
      clearBtn.style.display = 'none';
      dropZone.textContent = '点击或拖入 MP4 / GIF（自动抠像并烘焙为轻量帧）';
      this.setStatus('已清空本地自定义素材');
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

    customBody.append(
      fileInput,
      dropZone,
      tipEl,
      previewWrap,
      trimSection,
      styleRow,
      matteRow,
      tolRow,
      statusEl,
      actions
    );

    panel.append(head, seg, customBody);
    backdrop.append(panel);
    document.body.append(backdrop);
    this.backdrop = backdrop;

    window.addEventListener('keydown', this.onKeyDown);
    syncModeButtons();
    this.drawPreviewFrame();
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
    this.saveBtn = null;
    this.customBody = null;
    this.trimSection = null;
    // 关闭配置弹层立刻释放所有临时 RGB 预览帧，绝不常驻内存
    this.pendingFile = null;
    this.probeInfo = null;
    this.decodedClip = null;
    this.cb.onClose?.();
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') this.close();
  };

  private setStatus(msg: string): void {
    if (this.statusEl) this.statusEl.textContent = msg;
  }

  private syncTrimRange(): void {
    if (!this.probeInfo || !this.trimSection || !this.trimStartInput || !this.trimStartVal) return;
    const dur = this.probeInfo.durationSec;
    if (dur > 6.2) {
      this.trimSection.style.display = 'flex';
      const maxStart = Math.max(0, dur - this.config.clipDurationSec);
      this.trimStartInput.max = maxStart.toFixed(1);
      if (this.config.clipStartSec > maxStart) {
        this.config.clipStartSec = Number(maxStart.toFixed(1));
      }
      this.trimStartInput.value = String(this.config.clipStartSec);
      this.trimStartVal.textContent = `${this.config.clipStartSec.toFixed(1)}s / ${dur.toFixed(1)}s`;
    } else {
      this.trimSection.style.display = 'none';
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
    this.setStatus(`正在读取 ${file.name}...`);

    try {
      const info = await probeCustomMedia(file, ac.signal);
      if (ac.signal.aborted) return;
      this.pendingFile = file;
      this.probeInfo = info;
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
    this.setStatus('正在抽帧并生成实时抠像预览...');

    try {
      const clip = await decodeCustomMediaClip(this.pendingFile, {
        clipStartSec: this.config.clipStartSec,
        clipDurationSec: this.config.clipDurationSec,
        signal: ac.signal,
        onProgress: (cur, total) => {
          this.setStatus(`正在解码 ${cur}/${total} 帧...`);
        },
      });
      if (ac.signal.aborted) return;
      this.decodedClip = clip;
      this.previewIdx = 0;
      this.setStatus(`就绪：${clip.width}×${clip.height} · ${clip.frames.length} 帧（实时预览中）`);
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
    this.setStatus(`已吸取背景色 RGB(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`);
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
              ? '专业绿幕抠像'
              : res.strategy === 'chroma-blue'
                ? '专业蓝幕抠像'
                : res.strategy === 'solid-backdrop'
                  ? '纯色背景抠像'
                  : res.strategy === 'none'
                    ? '柔边原画'
                    : '吸色抠像';
        this.badgeEl.textContent = `${stratLabel} · 前景 ${Math.round(res.fgRatio * 100)}%`;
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
        this.badgeEl.textContent = `已存素材 · ${(saved.byteLength / 1024 / 1024).toFixed(2)} MB`;
      }
      return;
    }

    // 空预览提示
    const ctx = this.previewCanvas.getContext('2d')!;
    const cssW = this.previewCanvas.clientWidth || 320;
    const cssH = this.previewCanvas.clientHeight || 184;
    this.previewCanvas.width = cssW;
    this.previewCanvas.height = cssH;
    ctx.fillStyle = light ? '#f2f2f2' : '#0b0b0c';
    ctx.fillRect(0, 0, cssW, cssH);
    ctx.fillStyle = light ? 'rgba(0,0,0,0.42)' : 'rgba(255,255,255,0.42)';
    ctx.font = "12px system-ui, -apple-system, sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('上传 MP4 或 GIF 后在此实时预览抠像效果', cssW * 0.5, cssH * 0.5);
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
        this.setStatus('正在烘焙轻量 RG8 帧并写入本地缓存...');
        const baked = bakeCustomAsset(this.decodedClip, this.config);
        await this.cb.onSaveAsset(baked);
        this.cb.onModeChange('custom');
        this.close();
        return;
      }

      const saved = this.cb.getSavedAsset();
      if (saved) {
        // 仅更新风格/尺寸配置，无需重新解码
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
    matting: {
      mode: c.matting.mode,
      tolerance: c.matting.tolerance,
      feather: c.matting.feather,
      pickedRgb: c.matting.pickedRgb ? [...c.matting.pickedRgb] : undefined,
    },
  };
}
