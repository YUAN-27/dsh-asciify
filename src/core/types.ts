export type RenderStyle = 'dot-matrix' | 'ascii' | 'edge-ascii' | 'hybrid';
export type LayoutMode = 'hero' | 'ambient' | 'corner' | 'free';
export type LoopMode = 'loop' | 'ping-pong' | 'crossfade';
export type ThemeMode = 'dark' | 'light';
export type BgFilterMode = 'none' | 'dark' | 'light';

/**
 * 业务状态（与可见性、禁用、reduced-motion 等环境条件分离）
 */
export type BusinessState = 'idle-zero' | 'composing' | 'streaming' | 'reading';

/**
 * 解码阶段（Decode）产出的只读原始采样帧集合。
 * 保留未过滤、未平滑的灰度帧及可选软透明平面，支持可逆调参。
 */
export interface RawFrameSet {
  /** 资产 ID：源文件摘要 + 规范化采样参数 + pipelineVersion */
  readonly id: string;
  readonly pipelineVersion: number;
  readonly name: string;
  readonly mimeType: string;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly durationSec: number;
  readonly frameCount: number;
  readonly isStatic: boolean;
  readonly hasAlpha: boolean;
  /** 每个像素 1 byte：0 = 完全透明，1..255 = 归一化原始亮度（纯黑编码为 1） */
  readonly lumaFrames: readonly Uint8Array[];
  /** 可选软透明平面（0..255），仅在存在半透明像素时保留 */
  readonly alphaFrames?: readonly Uint8Array[];
  readonly byteLength: number;
  readonly createdAt: number;
}

/**
 * 处理阶段（Process）参数。
 * 修改任一字段后，应从 RawFrameSet 重新计算播放帧，禁止原地覆盖 RawFrameSet。
 */
export interface ProcessOptions {
  /** 目标输出网格宽度（最大不超过 RawFrameSet.width） */
  gridWidth: number;
  bgFilter: {
    mode: BgFilterMode;
    /** 0..255 阈值 */
    threshold: number;
  };
  /** 是否开启运动自适应时间平滑 */
  smoothing: boolean;
  /** 静止区旧帧权重（0..0.9），默认约 0.55 */
  smoothingStrength: number;
  /** 像素亮度变化超过此阈值视为高运动并减弱平滑（1..128），默认 28 */
  motionThreshold: number;
}

/**
 * 渲染阶段（Render）参数。
 * 修改任一字段仅更新 LUT、样式或绘制结果，不触发 Decode 或 Process。
 */
export interface RenderOptions {
  style: RenderStyle;
  theme: ThemeMode;
  /** 基础透明度 0..1 */
  opacity: number;
  /** 亮度偏移 -100..100 */
  brightness: number;
  /** 对比度倍率 0.2..3.0 */
  contrast: number;
  /** Gamma 曲线 0.3..3.0 */
  gamma: number;
  /** 滞回抗闪烁开关 */
  hysteresis: boolean;
  /** 滞回缓冲带（归一化阶梯宽度 0..0.45，推荐 0.14） */
  hysteresisBand: number;
  /** 是否反转亮度映射 */
  invert: boolean;
  /** ASCII 字符集（从暗到亮或低密度到高密度） */
  charset: string;
  /** 是否显示调试辅助（网格边框等） */
  showBounds?: boolean;
}

export interface FrameAssetMeta {
  readonly id: string;
  readonly pipelineVersion: number;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly frameCount: number;
  readonly isStatic: boolean;
  readonly hasAlpha: boolean;
  readonly hasEdge: boolean;
  readonly byteLength: number;
  readonly createdAt: number;
}

export interface DecodedFrameView {
  /** 0 = 透明，1..255 = 归一化亮度 */
  readonly luma: Uint8Array;
  /** 可选软透明平面（0..255） */
  readonly alpha?: Uint8Array;
  /** 可选边缘强度/方向编码（V0.2） */
  readonly edge?: Uint8Array;
}

export interface FrameSource {
  readonly meta: FrameAssetMeta;
  getFrame(index: number): DecodedFrameView;
  dispose(): void;
}

export interface DecodeLimits {
  /** 源文件字节上限（默认 20,000,000） */
  maxFileBytes: number;
  /** 源画面最大像素数（默认 3840 * 2160） */
  maxSourcePixels: number;
  /** 视频最长时间（秒，默认 15） */
  maxDurationSec: number;
  /** 目标采样帧率（12 或 15） */
  targetFps: 12 | 15;
  /** 最大抽取帧数（默认 225） */
  maxFrames: number;
  /** 最大采样网格长边（横屏 192x108，竖屏自动交换） */
  maxGridWidth: number;
  maxGridHeight: number;
  /** 单次 seek 超时（毫秒，默认 5000） */
  seekTimeoutMs: number;
}

export const PIPELINE_VERSION = 1;

export const DEFAULT_DECODE_LIMITS: DecodeLimits = {
  maxFileBytes: 20_000_000,
  maxSourcePixels: 3840 * 2160,
  maxDurationSec: 15,
  targetFps: 15,
  maxFrames: 225,
  maxGridWidth: 192,
  maxGridHeight: 108,
  seekTimeoutMs: 5000,
};

export const DEFAULT_PROCESS_OPTIONS: ProcessOptions = {
  gridWidth: 128,
  bgFilter: { mode: 'none', threshold: 18 },
  smoothing: true,
  smoothingStrength: 0.55,
  motionThreshold: 28,
};

export const DEFAULT_ASCII_CHARSET = ' .:-=+*#%@';

export const DEFAULT_RENDER_OPTIONS: RenderOptions = {
  style: 'dot-matrix',
  theme: 'dark',
  opacity: 0.85,
  brightness: 0,
  contrast: 1.15,
  gamma: 1.1,
  hysteresis: true,
  hysteresisBand: 0.14,
  invert: false,
  charset: DEFAULT_ASCII_CHARSET,
  showBounds: false,
};

export type DecodeErrorCode =
  | 'FILE_TOO_LARGE'
  | 'UNSUPPORTED_FORMAT'
  | 'INVALID_DIMENSIONS'
  | 'SOURCE_TOO_LARGE'
  | 'INVALID_DURATION'
  | 'DURATION_TOO_LONG'
  | 'SEEK_TIMEOUT'
  | 'ABORTED'
  | 'DECODE_FAILED';

export interface DecodeProgress {
  phase: 'validating' | 'decoding' | 'done';
  currentFrame: number;
  totalFrames: number;
  taskId: number;
}

/**
 * 状态机输入快照
 */
export interface MachineInput {
  enabled: boolean;
  mounted: boolean;
  pageVisible: boolean;
  sessionConfirmed: boolean;
  sessionKey: string;
  reducedMotion: boolean;
  businessState: BusinessState;
}

export type PlaybackDirective = 'stop-hidden' | 'static-first' | 'play-slow' | 'play-normal';

/**
 * 状态机裁决输出
 */
export interface MachineOutput {
  directive: PlaybackDirective;
  /** 是否可见（决定 DOM/CSS 展示；stop-hidden 为 false） */
  visible: boolean;
  /** 是否允许运行 rAF 动画循环 */
  shouldAnimate: boolean;
  /** 相对用户配置透明度的系数（0 / 0.35 / 1） */
  opacityFactor: number;
  /** 相对播放速度系数（0 / 0.5 / 1） */
  speedFactor: number;
  /** 命中的优先级规则编号（1..5） */
  matchedRule: 1 | 2 | 3 | 4 | 5;
  /** 实例切换/恢复令牌 */
  token: number;
  /** 原因说明（便于调试面板展示） */
  reason: string;
}

export interface PlayerSnapshot {
  isRunning: boolean;
  currentFrame: number;
  frameCount: number;
  loopCount: number;
  speed: number;
  loopMode: LoopMode;
  rafCallbacks: number;
  droppedFrames: number;
  frameWrapped: boolean;
}
