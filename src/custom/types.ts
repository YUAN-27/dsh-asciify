export type PluginBackgroundMode = 'celestial' | 'custom';
export type CustomRenderStyle = 'ascii' | 'dot-matrix';
export type CustomMattingMode = 'auto' | 'chroma' | 'dark' | 'light' | 'eyedropper' | 'none';

export interface CustomMattingOptions {
  mode: CustomMattingMode;
  /** 0..100 抠像强度（默认 38） */
  tolerance: number;
  /** 吸色模式下的目标背景 RGB (0..255) */
  pickedRgb?: readonly [number, number, number];
  /** 是否开启边缘软羽化与去溢色 */
  feather: boolean;
}

export interface CustomPlaybackConfig {
  style: CustomRenderStyle;
  /** 画面缩放比例（默认 0.92，自动黄金构图） */
  scale: number;
  /** 截取起始时间（秒） */
  clipStartSec: number;
  /** 截取时长（秒，默认 5s） */
  clipDurationSec: number;
  /** 自定义模式下是否显示零散 ASCII 星空背景（默认开启） */
  starfieldBg: boolean;
  /** 是否开启星尘汇聚/由外向内散回星空动效（默认关闭，依赖 starfieldBg） */
  starGatherEffect: boolean;
  matting: CustomMattingOptions;
}

export const DEFAULT_CUSTOM_MATTING: CustomMattingOptions = {
  mode: 'auto',
  tolerance: 38,
  feather: true,
};

export const DEFAULT_CUSTOM_CONFIG: CustomPlaybackConfig = {
  style: 'ascii',
  scale: 0.92,
  clipStartSec: 0,
  clipDurationSec: 5,
  starfieldBg: true,
  starGatherEffect: false,
  matting: { ...DEFAULT_CUSTOM_MATTING },
};

/** 解码阶段产出的紧凑低分辨率 RGBA 预览帧（仅配置弹层打开期间暂存，保存后立即释放） */
export interface RgbFrameSample {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
  readonly durationMs: number;
}

export interface DecodedMediaClip {
  readonly name: string;
  readonly mimeType: string;
  readonly isGif: boolean;
  readonly sourceWidth: number;
  readonly sourceHeight: number;
  readonly sourceDurationSec: number;
  readonly clipStartSec: number;
  readonly clipDurationSec: number;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly frames: readonly RgbFrameSample[];
}

export interface MediaProbeInfo {
  readonly name: string;
  readonly mimeType: string;
  readonly isGif: boolean;
  readonly width: number;
  readonly height: number;
  readonly durationSec: number;
}

/**
 * 离线烘焙后的超轻量自定义动画资产（持久化至 IndexedDB，运行期仅占 ~41 KB GPU 显存）。
 * 每帧为紧密排列的 RG8 双通道数据（2 bytes/px：[luma, alpha]）。
 */
export interface BakedCustomAsset {
  readonly id: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly frameCount: number;
  readonly durationMs: number;
  readonly frames: readonly Uint8Array[];
  readonly config: CustomPlaybackConfig;
  readonly byteLength: number;
  readonly createdAt: number;
}

export interface CropRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
