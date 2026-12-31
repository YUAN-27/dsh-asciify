import { decodeCustomMediaClip, probeCustomMedia } from '../custom/gif-mp4-decoder.ts';
import { bakeCustomAsset, matteFrameRgba } from '../custom/matting.ts';
import { disposePreviewScratch, renderMattingPreview2d } from '../custom/preview-2d.ts';
import { estimateStorageUsage, type SaveAssetResult } from '../custom/storage.ts';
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
import {
  detectLocale,
  formatBytesShort,
  formatLocaleMessage,
  type AsciifyLocale,
  type LocaleKey,
} from './i18n.ts';
import { DialogA11yController, wireTablistKeyboard } from './popover-a11y.ts';

export { POPOVER_CSS } from './popover-styles.ts';

export interface ConfigPopoverCallbacks {
  readonly getMode: () => PluginBackgroundMode;
  readonly getSavedAsset: () => BakedCustomAsset | null;
  readonly isLight: () => boolean;
  readonly getLocale?: () => AsciifyLocale;
  readonly getWebglError?: () => string | null;
  readonly onModeChange: (mode: PluginBackgroundMode) => void;
  readonly onSaveAsset: (asset: BakedCustomAsset) => Promise<SaveAssetResult | void>;
  readonly onClearAsset: () => Promise<void>;
  readonly onClose?: () => void;
}

const MATTING_MODES: ReadonlyArray<{ id: CustomMattingMode; key: LocaleKey }> = [
  { id: 'auto', key: 'matteAuto' },
  { id: 'chroma', key: 'matteChroma' },
  { id: 'eyedropper', key: 'matteEyedropper' },
  { id: 'none', key: 'matteNone' },
];

function dom<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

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
 * Linear 风格极简现代配置弹层（零 React 依赖，遵循 WAI-ARIA 模态与双语文案规范）：
 * - 互斥切换「地球 / 月球」与「自定义动画」
 * - 完整 Focus Trap、自动聚焦、关闭恢复焦点、背景滚动锁定与 inert 隔离
 * - 全量 zh / en 国际化，区分 QuotaExceededError 并展示本地存储占用与清理入口
 */
export class AsciifyConfigPopover {
  private readonly cb: ConfigPopoverCallbacks;
  private readonly a11y = new DialogA11yController();

  private backdrop: HTMLDivElement | null = null;
  private previewCanvas: HTMLCanvasElement | null = null;
  private previewRect = { drawX: 0, drawY: 0, drawW: 1, drawH: 1 };
  private statusEl: HTMLDivElement | null = null;
  private badgeEl: HTMLDivElement | null = null;
  private fileNameEl: HTMLSpanElement | null = null;
  private storageInfoEl: HTMLDivElement | null = null;
  private uploadBtn: HTMLButtonElement | null = null;
  private clearBtn: HTMLButtonElement | null = null;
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

  private locale(): AsciifyLocale {
    return this.cb.getLocale ? this.cb.getLocale() : detectLocale();
  }

  private t(key: LocaleKey, params?: Record<string, string | number>): string {
    return formatLocaleMessage(this.locale(), key, params);
  }

  open(): void {
    if (this.backdrop) return;
    this.mode = this.cb.getMode();
    const saved = this.cb.getSavedAsset();
    this.config = cloneConfig(saved?.config ?? DEFAULT_CUSTOM_CONFIG);

    const light = this.cb.isLight();
    const backdrop = dom('div', 'dsh-asciify-backdrop');
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) this.close();
    });

    const panel = dom('div', 'dsh-asciify-panel');
    panel.tabIndex = -1;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'dsh-af-dialog-title');
    panel.dataset.light = light ? '1' : '0';
    panel.addEventListener('click', (e) => e.stopPropagation());

    // 1. 顶部标题栏
    const head = dom('div', 'dsh-af-head');
    const titleWrap = dom('div', 'dsh-af-title-wrap');
    const title = dom('h2', 'dsh-af-title', this.t('dialogTitle'));
    title.id = 'dsh-af-dialog-title';
    const brand = dom('span', 'dsh-af-brand', 'DSH Asciify');
    brand.setAttribute('translate', 'no');
    titleWrap.append(title, brand);

    const closeBtn = dom('button', 'dsh-af-close');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', this.t('closeDialog'));
    closeBtn.append(createCloseSvg());
    closeBtn.addEventListener('click', () => this.close());
    head.append(titleWrap, closeBtn);

    // 2. 内容主体
    const body = dom('div', 'dsh-af-body');

    const webglErr = this.cb.getWebglError?.();
    if (webglErr) {
      const warnBanner = dom('div', 'dsh-af-warn-banner', webglErr);
      warnBanner.setAttribute('role', 'status');
      body.append(warnBanner);
    }

    // 模式切换分段器（完整 WAI-ARIA tablist + tab + tabpanel）
    const seg = dom('div', 'dsh-af-seg');
    seg.setAttribute('role', 'tablist');
    seg.setAttribute('aria-label', this.t('modeGroupLabel'));

    const btnCelestial = dom('button', undefined, this.t('tabCelestial'));
    btnCelestial.id = 'dsh-af-tab-celestial';
    btnCelestial.type = 'button';
    btnCelestial.setAttribute('role', 'tab');
    btnCelestial.setAttribute('aria-controls', 'dsh-af-panel-celestial');

    const btnCustom = dom('button', undefined, this.t('tabCustom'));
    btnCustom.id = 'dsh-af-tab-custom';
    btnCustom.type = 'button';
    btnCustom.setAttribute('role', 'tab');
    btnCustom.setAttribute('aria-controls', 'dsh-af-panel-custom');
    seg.append(btnCelestial, btnCustom);

    // 星体模式精简说明
    const celestialNote = dom('div', 'dsh-af-celestial-note');
    celestialNote.id = 'dsh-af-panel-celestial';
    celestialNote.setAttribute('role', 'tabpanel');
    celestialNote.setAttribute('aria-labelledby', 'dsh-af-tab-celestial');
    celestialNote.append(
      dom('strong', undefined, this.t('celestialHeading')),
      dom('span', undefined, this.t('celestialDesc'))
    );
    this.celestialNote = celestialNote;

    // 自定义动画主体区
    const customBody = dom('div');
    customBody.id = 'dsh-af-panel-custom';
    customBody.setAttribute('role', 'tabpanel');
    customBody.setAttribute('aria-labelledby', 'dsh-af-tab-custom');
    customBody.style.display = 'flex';
    customBody.style.flexDirection = 'column';
    customBody.style.gap = '10px';
    this.customBody = customBody;

    const fileInput = dom('input');
    fileInput.type = 'file';
    fileInput.accept = 'video/mp4,video/webm,image/gif,.mp4,.webm,.gif';
    fileInput.hidden = true;
    fileInput.setAttribute('aria-label', this.t('uploadInputLabel'));
    fileInput.addEventListener('change', () => {
      const f = fileInput.files?.[0];
      if (f) void this.handleFileSelected(f);
      fileInput.value = '';
    });

    const mediaCard = dom('div', 'dsh-af-media-card');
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

    const previewWrap = dom('div', 'dsh-af-preview-wrap');
    const previewCanvas = dom('canvas', 'dsh-af-preview');
    previewCanvas.addEventListener('click', (e) => this.handlePreviewClick(e));
    const badgeEl = dom(
      'div',
      'dsh-af-badge',
      saved
        ? `${saved.width}×${saved.height} · ${(saved.byteLength / 1024 / 1024).toFixed(2)}\u00A0MB`
        : this.t('noAsset')
    );
    previewWrap.append(previewCanvas, badgeEl);
    this.previewCanvas = previewCanvas;
    this.badgeEl = badgeEl;

    const fileBar = dom('div', 'dsh-af-filebar');
    const fileNameEl = dom('span', 'dsh-af-filename', saved ? saved.name : this.t('dropOrSelect'));
    fileNameEl.dataset.has = saved ? '1' : '0';
    fileNameEl.title = saved ? saved.name : '';
    this.fileNameEl = fileNameEl;

    const uploadBtn = dom('button', 'dsh-af-upload-btn', saved ? this.t('replaceFile') : this.t('selectFile'));
    uploadBtn.type = 'button';
    uploadBtn.addEventListener('click', () => fileInput.click());
    this.uploadBtn = uploadBtn;

    fileBar.append(fileNameEl, uploadBtn);
    mediaCard.append(previewWrap, fileBar);

    const tipEl = dom('div', 'dsh-af-tip', this.t('mattingTip'));

    const storageInfoEl = dom('div', 'dsh-af-storage');
    storageInfoEl.hidden = !saved;
    this.storageInfoEl = storageInfoEl;
    if (saved) void this.refreshStorageFootprint(saved.byteLength);

    // 结构化属性分组卡片
    const group = dom('div', 'dsh-af-group');

    // 条件行：超长视频截取起点
    const trimRow = dom('div', 'dsh-af-row');
    trimRow.hidden = true;
    const trimLbl = dom('label', 'dsh-af-label', this.t('trimStart'));
    trimLbl.htmlFor = 'dsh-af-trim';
    const trimStartInput = dom('input', 'dsh-af-range');
    trimStartInput.id = 'dsh-af-trim';
    trimStartInput.type = 'range';
    trimStartInput.min = '0';
    trimStartInput.max = '10';
    trimStartInput.step = '0.2';
    trimStartInput.value = String(this.config.clipStartSec);
    syncRangePct(trimStartInput);
    const trimStartVal = dom('span', 'dsh-af-num', `${this.config.clipStartSec.toFixed(1)}s`);
    trimStartInput.addEventListener('input', () => {
      this.config.clipStartSec = Number(trimStartInput.value);
      syncRangePct(trimStartInput);
      trimStartVal.textContent = `${this.config.clipStartSec.toFixed(1)}s`;
    });
    trimStartInput.addEventListener('change', () => {
      void this.redecodeCurrentClip();
    });
    trimRow.append(trimLbl, trimStartInput, trimStartVal);
    this.trimRow = trimRow;
    this.trimStartInput = trimStartInput;
    this.trimStartVal = trimStartVal;

    // 行 1：画面风格
    const styleRow = dom('div', 'dsh-af-row');
    const styleSeg = dom('div', 'dsh-af-mini-seg');
    styleSeg.setAttribute('role', 'group');
    styleSeg.setAttribute('aria-label', this.t('renderStyle'));
    const styleEntries: ReadonlyArray<{ id: CustomRenderStyle; key: LocaleKey }> = [
      { id: 'ascii', key: 'styleAscii' },
      { id: 'dot-matrix', key: 'styleDot' },
    ];
    const styleBtns: HTMLButtonElement[] = [];
    for (const s of styleEntries) {
      const b = dom('button', undefined, this.t(s.key));
      b.type = 'button';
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
    styleRow.append(dom('span', 'dsh-af-label', this.t('renderStyle')), styleSeg);

    // 行 2：智能抠像
    const matteRow = dom('div', 'dsh-af-row');
    const matteSeg = dom('div', 'dsh-af-mini-seg');
    matteSeg.setAttribute('role', 'group');
    matteSeg.setAttribute('aria-label', this.t('mattingLabel'));
    const matteBtns: HTMLButtonElement[] = [];
    for (const m of MATTING_MODES) {
      const b = dom('button', undefined, this.t(m.key));
      b.type = 'button';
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
        this.setStatus(m.id === 'eyedropper' ? this.t('statusEyedropperHint') : '');
        this.drawPreviewFrame();
      });
      matteBtns.push(b);
      matteSeg.append(b);
    }
    matteRow.append(dom('span', 'dsh-af-label', this.t('mattingLabel')), matteSeg);

    // 行 3：抠像强度
    const tolRow = dom('div', 'dsh-af-row');
    const tolLbl = dom('label', 'dsh-af-label', this.t('mattingStrength'));
    tolLbl.htmlFor = 'dsh-af-tol';
    const tolInput = dom('input', 'dsh-af-range');
    tolInput.id = 'dsh-af-tol';
    tolInput.type = 'range';
    tolInput.min = '0';
    tolInput.max = '100';
    tolInput.step = '1';
    tolInput.value = String(this.config.matting.tolerance);
    syncRangePct(tolInput);
    const tolVal = dom('span', 'dsh-af-num', String(this.config.matting.tolerance));
    tolInput.addEventListener('input', () => {
      this.config.matting.tolerance = Number(tolInput.value);
      syncRangePct(tolInput);
      tolVal.textContent = tolInput.value;
      this.drawPreviewFrame();
    });
    tolRow.append(tolLbl, tolInput, tolVal);

    // 行 4：星空顶背景开关
    const starRow = dom('div', 'dsh-af-row');
    const starMeta = dom('div', 'dsh-af-row-meta');
    const starLbl = dom('label', 'dsh-af-label', this.t('starfieldLabel'));
    starLbl.htmlFor = 'dsh-af-starfield';
    starMeta.append(starLbl, dom('span', 'dsh-af-sub', this.t('starfieldSub')));

    const starSwitch = dom('button', 'dsh-af-switch');
    starSwitch.id = 'dsh-af-starfield';
    starSwitch.type = 'button';
    starSwitch.setAttribute('role', 'switch');
    starSwitch.setAttribute('aria-label', this.t('starfieldAria'));
    starRow.append(starMeta, starSwitch);

    // 行 5：星尘汇聚开关
    const gatherRow = dom('div', 'dsh-af-row');
    const gatherMeta = dom('div', 'dsh-af-row-meta');
    const gatherLbl = dom('label', 'dsh-af-label', this.t('starGatherLabel'));
    gatherLbl.htmlFor = 'dsh-af-gather';
    gatherMeta.append(gatherLbl, dom('span', 'dsh-af-sub', this.t('starGatherSub')));

    const gatherSwitch = dom('button', 'dsh-af-switch');
    gatherSwitch.id = 'dsh-af-gather';
    gatherSwitch.type = 'button';
    gatherSwitch.setAttribute('role', 'switch');
    gatherSwitch.setAttribute('aria-label', this.t('starGatherAria'));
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
    customBody.append(fileInput, mediaCard, tipEl, storageInfoEl, group);

    body.append(seg, celestialNote, customBody);

    // 3. 底部操作栏
    const foot = dom('div', 'dsh-af-foot');
    this.footerEl = foot;

    const statusEl = dom('div', 'dsh-af-status');
    statusEl.setAttribute('aria-live', 'polite');
    this.statusEl = statusEl;

    const actions = dom('div', 'dsh-af-actions');
    const clearBtn = dom('button', 'dsh-af-btn dsh-af-btn-danger', this.t('clearBtn'));
    clearBtn.type = 'button';
    clearBtn.hidden = !saved;
    this.clearBtn = clearBtn;
    clearBtn.addEventListener('click', async () => {
      await this.cb.onClearAsset();
      this.pendingFile = null;
      this.decodedClip = null;
      clearBtn.hidden = true;
      if (this.storageInfoEl) this.storageInfoEl.hidden = true;
      if (this.fileNameEl) {
        this.fileNameEl.dataset.has = '0';
        this.fileNameEl.title = '';
        this.fileNameEl.textContent = this.t('dropOrSelect');
      }
      if (this.uploadBtn) this.uploadBtn.textContent = this.t('selectFile');
      if (this.saveBtn) this.saveBtn.disabled = true;
      this.setStatus(this.t('statusCleared'));
      this.drawPreviewFrame();
    });

    const saveBtn = dom('button', 'dsh-af-btn dsh-af-btn-primary', this.t('applyBtn'));
    saveBtn.type = 'button';
    saveBtn.disabled = !saved && !this.decodedClip;
    saveBtn.addEventListener('click', () => void this.handleApply());
    this.saveBtn = saveBtn;

    actions.append(clearBtn, saveBtn);
    foot.append(statusEl, actions);

    const syncModeButtons = () => {
      const isCustom = this.mode === 'custom';
      btnCelestial.dataset.active = isCustom ? '0' : '1';
      btnCelestial.setAttribute('aria-selected', isCustom ? 'false' : 'true');
      btnCelestial.tabIndex = isCustom ? -1 : 0;
      btnCustom.dataset.active = isCustom ? '1' : '0';
      btnCustom.setAttribute('aria-selected', isCustom ? 'true' : 'false');
      btnCustom.tabIndex = isCustom ? 0 : -1;

      if (this.customBody) {
        this.customBody.style.display = isCustom ? 'flex' : 'none';
        this.customBody.hidden = !isCustom;
      }
      if (this.celestialNote) {
        this.celestialNote.style.display = isCustom ? 'none' : 'block';
        this.celestialNote.hidden = isCustom;
      }
      if (this.footerEl) {
        this.footerEl.style.display = isCustom ? 'flex' : 'none';
        this.footerEl.hidden = !isCustom;
      }
      if (isCustom) {
        this.startPreviewLoop();
        this.drawPreviewFrame();
      } else {
        this.stopPreviewLoop();
      }
    };

    const selectMode = (next: PluginBackgroundMode) => {
      this.mode = next;
      this.cb.onModeChange(next);
      syncModeButtons();
    };

    btnCelestial.addEventListener('click', () => selectMode('celestial'));
    btnCustom.addEventListener('click', () => selectMode('custom'));
    wireTablistKeyboard(seg, [btnCelestial, btnCustom], (index) => {
      selectMode(index === 0 ? 'celestial' : 'custom');
    });

    panel.append(head, body, foot);
    backdrop.append(panel);
    document.body.append(backdrop);
    this.backdrop = backdrop;

    syncModeButtons();
    window.addEventListener('keydown', this.onKeyDown);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.a11y.activate(backdrop, panel, this.mode === 'custom' ? btnCustom : btnCelestial);
  }

  close(): void {
    if (!this.backdrop) return;
    this.decodeAbort?.abort();
    this.decodeAbort = null;
    this.stopPreviewLoop();
    window.removeEventListener('keydown', this.onKeyDown);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    if (this.previewCanvas) {
      this.previewCanvas.width = 0;
      this.previewCanvas.height = 0;
    }
    disposePreviewScratch();
    this.backdrop.remove();
    this.backdrop = null;
    this.previewCanvas = null;
    this.statusEl = null;
    this.badgeEl = null;
    this.fileNameEl = null;
    this.storageInfoEl = null;
    this.uploadBtn = null;
    this.clearBtn = null;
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
    this.a11y.deactivate();
    this.cb.onClose?.();
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      this.close();
      return;
    }
    this.a11y.handleTabKey(e);
  };

  private readonly onVisibilityChange = (): void => {
    if (!this.backdrop) return;
    if (document.visibilityState !== 'visible') {
      this.stopPreviewLoop();
    } else if (this.mode === 'custom') {
      this.startPreviewLoop();
    }
  };

  private setStatus(msg: string, tone: 'normal' | 'warn' = 'normal'): void {
    if (this.statusEl) {
      this.statusEl.textContent = msg;
      this.statusEl.title = msg;
      this.statusEl.dataset.tone = tone;
    }
  }

  private async refreshStorageFootprint(assetByteLength: number): Promise<void> {
    if (!this.storageInfoEl) return;
    const assetMb = (assetByteLength / 1024 / 1024).toFixed(2);
    this.storageInfoEl.hidden = false;
    this.storageInfoEl.textContent = this.t('storageFootprint', { asset: assetMb });

    const est = await estimateStorageUsage();
    if (!this.storageInfoEl || !est || est.quotaBytes <= 0) return;
    this.storageInfoEl.textContent = this.t('storageFootprintWithQuota', {
      asset: assetMb,
      used: formatBytesShort(est.usageBytes),
      quota: formatBytesShort(est.quotaBytes),
    });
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
    this.setStatus(this.t('statusReading', { name: file.name }));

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
      if (this.uploadBtn) this.uploadBtn.textContent = this.t('replaceFile');
      this.config.clipDurationSec = Math.min(5, Math.max(0.5, info.durationSec));
      this.config.clipStartSec = 0;
      this.syncTrimRange();
      await this.redecodeCurrentClip();
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        this.setStatus((err as Error)?.message || this.t('statusReadFailed'), 'warn');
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
    this.setStatus(this.t('statusDecoding'));

    try {
      const clip = await decodeCustomMediaClip(this.pendingFile, {
        clipStartSec: this.config.clipStartSec,
        clipDurationSec: this.config.clipDurationSec,
        signal: ac.signal,
        onProgress: (cur, total) => {
          this.setStatus(this.t('statusDecodingProgress', { cur, total }));
        },
      });
      if (ac.signal.aborted) return;
      this.decodedClip = clip;
      this.previewIdx = 0;
      this.setStatus(this.t('statusReady', { w: clip.width, h: clip.height, frames: clip.frames.length }));
      this.drawPreviewFrame();
      this.startPreviewLoop();
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        this.setStatus((err as Error)?.message || this.t('statusDecodeFailed'), 'warn');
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
    this.setStatus(this.t('statusPicked', { r: rgb[0], g: rgb[1], b: rgb[2] }));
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
        const stratKey: LocaleKey =
          res.strategy === 'native-alpha'
            ? 'stratNativeAlpha'
            : res.strategy === 'chroma-green'
              ? 'stratChromaGreen'
              : res.strategy === 'chroma-blue'
                ? 'stratChromaBlue'
                : res.strategy === 'solid-backdrop'
                  ? 'stratSolidBackdrop'
                  : res.strategy === 'none'
                    ? 'stratNone'
                    : 'stratEyedropper';
        this.badgeEl.textContent = `${this.t(stratKey)} · ${Math.round(res.fgRatio * 100)}%`;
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
    const ctx = this.previewCanvas.getContext('2d');
    if (!ctx) return;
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
    ctx.fillText(this.t('emptyPreviewText'), cssW * 0.5, cssH * 0.5);
  }

  private startPreviewLoop(): void {
    if (this.previewTimer !== null || document.visibilityState !== 'visible') return;
    this.previewTimer = window.setInterval(() => {
      if (document.hidden || document.visibilityState !== 'visible') {
        this.stopPreviewLoop();
        return;
      }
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
      let target: BakedCustomAsset | null = null;
      if (this.decodedClip) {
        this.setStatus(this.t('statusBaking'));
        target = bakeCustomAsset(this.decodedClip, this.config);
      } else {
        const saved = this.cb.getSavedAsset();
        if (saved) {
          target = { ...saved, config: cloneConfig(this.config) };
        }
      }
      if (!target) return;

      const saveRes = await this.cb.onSaveAsset(target);
      this.cb.onModeChange('custom');

      if (saveRes && !saveRes.ok) {
        const warnKey: LocaleKey =
          saveRes.reason === 'quota'
            ? 'statusQuotaExceeded'
            : saveRes.reason === 'unavailable'
              ? 'statusStorageUnavailable'
              : 'statusPersistFailed';
        this.setStatus(this.t(warnKey), 'warn');
        if (this.clearBtn) this.clearBtn.hidden = false;
        void this.refreshStorageFootprint(target.byteLength);
        return;
      }

      this.close();
    } catch (err) {
      this.setStatus((err as Error)?.message || this.t('statusSaveFailed'), 'warn');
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
