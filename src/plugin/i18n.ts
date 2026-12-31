export type AsciifyLocale = 'zh' | 'en';

export const LOCALE_MESSAGES = {
  zh: {
    enabled: '启用 ASCII 空态背景',
    configure: '配置星体 / 自定义动画',
    reset: '重置 / 预览',
    modeCelestial: '地球/月球',
    modeCustom: '自定义动画',
    fabTitle: 'DSH Asciify 背景设置（星体 / 自定义 MP4·GIF）',
    dialogTitle: '空态背景',
    closeDialog: '关闭设置',
    modeGroupLabel: '空态背景模式',
    tabCelestial: '地球 / 月球',
    tabCustom: '自定义动画',
    celestialHeading: '星空顶 · 拟真地球与月球',
    celestialDesc: '点击地球或月球本体平滑切换近景与高空巡航；发送消息后自动释放显存。',
    uploadInputLabel: '上传自定义 MP4 或 GIF 素材',
    noAsset: '暂无素材',
    dropOrSelect: '拖入或选择 MP4 / GIF',
    replaceFile: '更换',
    selectFile: '选择文件',
    mattingTip:
      '建议单一主体 + 纯色 / 绿幕 / 透明底素材；复杂实景可先用 unscreen.com 或让 AI 用 RobustVideoMatting / rembg 预抠。',
    trimStart: '截取起点',
    renderStyle: '画面风格',
    styleAscii: 'ASCII 字符',
    styleDot: '细腻点阵',
    mattingLabel: '智能抠像',
    matteAuto: '自动',
    matteChroma: '绿幕',
    matteEyedropper: '吸色',
    matteNone: '关闭',
    mattingStrength: '抠像强度',
    starfieldLabel: '星空顶背景',
    starfieldSub: '静默时柔和微光呼吸，播放时隐入纯黑',
    starfieldAria: '星空顶背景',
    starGatherLabel: '星尘汇聚',
    starGatherSub: '四面汇聚成形，由外向内散回星空',
    starGatherAria: '星尘汇聚',
    clearBtn: '清空',
    applyBtn: '应用并预览',
    statusCleared: '已清空素材',
    statusEyedropperHint: '点击预览图中背景区域吸取颜色',
    statusReading: '正在读取 {name}…',
    statusReadFailed: '读取素材失败',
    statusDecoding: '正在抽帧并生成预览…',
    statusDecodingProgress: '正在解码 {cur}/{total} 帧…',
    statusDecodeFailed: '抽帧失败',
    statusReady: '就绪 · {w}×{h} · {frames} 帧',
    statusPicked: '已吸色 RGB({r}, {g}, {b})',
    statusBaking: '正在烘焙轻量帧并保存…',
    statusSaveFailed: '保存失败',
    statusQuotaExceeded: '本地空间不足，仅本次会话生效（可清空旧素材释放空间）',
    statusStorageUnavailable: '本地存储不可用，仅本次会话生效',
    statusPersistFailed: '本地保存失败，仅本次会话生效',
    storageFootprint: '本地占用 {asset} MB',
    storageFootprintWithQuota: '素材 {asset} MB · 站点已用 {used}/{quota}',
    stratNativeAlpha: '原生透明',
    stratChromaGreen: '专业绿幕',
    stratChromaBlue: '专业蓝幕',
    stratSolidBackdrop: '纯色抠像',
    stratNone: '原画柔边',
    stratEyedropper: '吸色抠像',
    emptyPreviewText: '拖入 MP4 或 GIF 实时预览抠像效果',
    webglUnavailable: 'WebGL2 不可用，ASCII 空态背景已降级关闭（请检查显卡驱动或硬件加速设置）。',
    dismissNotice: '关闭提示',
  },
  en: {
    enabled: 'Enable ASCII zero-state background',
    configure: 'Configure Celestial / Custom',
    reset: 'Reset / Preview',
    modeCelestial: 'Earth / Moon',
    modeCustom: 'Custom',
    fabTitle: 'DSH Asciify background settings (Celestial / Custom MP4·GIF)',
    dialogTitle: 'Zero-State Backdrop',
    closeDialog: 'Close settings',
    modeGroupLabel: 'Backdrop mode',
    tabCelestial: 'Earth / Moon',
    tabCustom: 'Custom',
    celestialHeading: 'Starlight Headliner · Earth & Moon',
    celestialDesc:
      'Click Earth or the Moon to glide between close-up and patrol; GPU memory is released when chatting.',
    uploadInputLabel: 'Upload custom MP4 or GIF asset',
    noAsset: 'No asset',
    dropOrSelect: 'Drop or choose MP4 / GIF',
    replaceFile: 'Replace',
    selectFile: 'Choose file',
    mattingTip:
      'Works best with a single subject on solid, green-screen, or transparent backgrounds. For complex scenes, pre-matte via unscreen.com, RobustVideoMatting, or rembg.',
    trimStart: 'Trim start',
    renderStyle: 'Style',
    styleAscii: 'ASCII',
    styleDot: 'Dot Matrix',
    mattingLabel: 'Matting',
    matteAuto: 'Auto',
    matteChroma: 'Chroma',
    matteEyedropper: 'Pick',
    matteNone: 'Off',
    mattingStrength: 'Threshold',
    starfieldLabel: 'Starlight backdrop',
    starfieldSub: 'Soft ambient twinkle at rest, fades to black while playing',
    starfieldAria: 'Starlight backdrop',
    starGatherLabel: 'Star gather',
    starGatherSub: 'Particles gather from afar and scatter back into stars',
    starGatherAria: 'Star gather',
    clearBtn: 'Clear',
    applyBtn: 'Apply & Preview',
    statusCleared: 'Asset cleared',
    statusEyedropperHint: 'Click a background area in the preview to pick its color',
    statusReading: 'Reading {name}…',
    statusReadFailed: 'Failed to read media',
    statusDecoding: 'Sampling frames for preview…',
    statusDecodingProgress: 'Decoding frame {cur}/{total}…',
    statusDecodeFailed: 'Frame decode failed',
    statusReady: 'Ready · {w}×{h} · {frames} frames',
    statusPicked: 'Picked RGB({r}, {g}, {b})',
    statusBaking: 'Baking compact frames…',
    statusSaveFailed: 'Save failed',
    statusQuotaExceeded: 'Storage quota exceeded — active for this session only (clear storage to free space)',
    statusStorageUnavailable: 'Local storage unavailable — active for this session only',
    statusPersistFailed: 'Failed to persist locally — active for this session only',
    storageFootprint: 'Asset {asset} MB',
    storageFootprintWithQuota: 'Asset {asset} MB · Origin {used}/{quota}',
    stratNativeAlpha: 'Alpha',
    stratChromaGreen: 'Green Key',
    stratChromaBlue: 'Blue Key',
    stratSolidBackdrop: 'Solid Key',
    stratNone: 'Soft Edge',
    stratEyedropper: 'Picked Key',
    emptyPreviewText: 'Drop an MP4 or GIF to preview matting live',
    webglUnavailable: 'WebGL2 is unavailable; ASCII zero-state backdrop is disabled (check hardware acceleration).',
    dismissNotice: 'Dismiss notice',
  },
} as const;

export type LocaleKey = keyof (typeof LOCALE_MESSAGES)['zh'];

export function detectLocale(explicit?: string | null): AsciifyLocale {
  const candidates = [
    explicit,
    typeof document !== 'undefined' ? document.documentElement?.lang : undefined,
    typeof navigator !== 'undefined' ? navigator.language : undefined,
  ];
  for (const raw of candidates) {
    if (!raw || typeof raw !== 'string') continue;
    const lower = raw.trim().toLowerCase();
    if (!lower) continue;
    if (lower.startsWith('zh')) return 'zh';
    if (lower.startsWith('en')) return 'en';
  }
  return 'zh';
}

export function formatLocaleMessage(
  locale: AsciifyLocale,
  key: LocaleKey,
  params?: Record<string, string | number>
): string {
  const dict = LOCALE_MESSAGES[locale] ?? LOCALE_MESSAGES.zh;
  let text: string = dict[key] ?? LOCALE_MESSAGES.zh[key];
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replace(`{${k}}`, String(v));
    }
  }
  return text;
}

export function formatBytesShort(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${Math.round(bytes)} B`;
}
