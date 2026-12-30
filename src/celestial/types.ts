export type CelestialView = 'earth-ambient' | 'orbit' | 'moon-ambient';
export type CelestialHitTarget = 'earth' | 'moon' | 'space';

export type EarthBiome =
  | 'deep-ocean'
  | 'shelf'
  | 'land'
  | 'highland'
  | 'mountain'
  | 'desert'
  | 'ice'
  | 'coast'
  | 'plate-edge';

export type MoonBiome =
  | 'maria'
  | 'basin'
  | 'highland'
  | 'crater-floor'
  | 'crater-rim'
  | 'ridge'
  | 'ray';

/**
 * 球面采样点（lat: -π/2..π/2，lon: -π..π）
 * 地球与月球共用统一数据结构，便于渲染器做连续形态与色彩映射。
 */
export interface SurfaceSample {
  /** 归一化海拔：-1（深海/月海盆地）.. 0（海平面/基准面）.. 1（山脉/坑缘峰顶） */
  readonly elevation: number;
  /** 是否为大陆/高地主体 */
  readonly isLand: boolean;
  /** 边缘特征强度 0..1（地球：海岸线/板块边界；月球：坑缘/山脊） */
  readonly edge: number;
  /** 细腻纹理提示 0..1（决定 circuit-trace 与 glyph-block 混合比例） */
  readonly ridge: number;
  /** 辅助亮点掩码 0..1（地球：城市灯光；月球：辐射纹/反光点） */
  readonly glint: number;
  /** 地球云层覆盖 0..1（月球恒为 0） */
  readonly cloud: number;
  /** 温度/纬度或特征分类标签 */
  readonly biome: EarthBiome | MoonBiome;
}

export interface CelestialBodyProjection {
  readonly id: 'earth' | 'moon';
  /** 屏幕归一化坐标（0..1）或像素坐标，取决于调用方传入宽高 */
  readonly x: number;
  readonly y: number;
  /** 屏幕半径（像素） */
  readonly radius: number;
  /** 深度值：越小越远，越大越近（用于地球/月球前后遮挡排序） */
  readonly depth: number;
  /** 当前球体自转偏航角（弧度） */
  readonly yaw: number;
  /** 当前球体俯仰角（弧度） */
  readonly pitch: number;
  /** 当前屏幕可见权重 0..1 */
  readonly visibility: number;
}

export type FlightDirection = 'none' | 'in' | 'out' | 'lateral';

export interface CameraSnapshot {
  readonly view: CelestialView;
  readonly targetView: CelestialView;
  /** 宏观场权重：1 = 完全铺满屏幕的低调字符块模式；0 = 纯净轨道球体模式 */
  readonly ambientWeight: number;
  /** 活跃色彩强度：静默时 ~0.30，轨道/穿梭态 ~1.0+ */
  readonly intensity: number;
  /** 当前镜头对焦主星体：0 = 地球，1 = 月球 */
  readonly bodyFocus: number;
  /** 镜头缩放系数（连续指数缩放：1 = 轨道全景，最大约 14 = 贴近地表） */
  readonly zoom: number;
  /** 当前穿梭进度 0..1（静止时为 1） */
  readonly flightProgress: number;
  /** 高速穿梭速度强度 0..1（用于驱动径向速度线、云层穿行与短暂色散提亮） */
  readonly warpSpeed: number;
  /** 穿梭方向：in 俯冲宏观->微观，out 拉升微观->宏观，lateral 地月横向跃迁 */
  readonly flightDirection: FlightDirection;
  /** 穿梭出发/目标视图（供渲染器做无缝星球展开与云层穿透） */
  readonly flightFromView: CelestialView;
  /** 轨道高空巡航进度 [0, 1)：0 为最右屏幕外，向右到左平滑移动至 1 后无缝回到 0 */
  readonly patrolPhase: number;
  /** 地球自转角（弧度） */
  readonly earthYaw: number;
  /** 月球自转角（弧度） */
  readonly moonYaw: number;
  /** 月球公转角（弧度） */
  readonly moonOrbitAngle: number;
  /** 过渡动画进度/是否仍在穿梭中 */
  readonly isSettling: boolean;
  /** 累计经过时间（秒） */
  readonly elapsedSec: number;
  /** 本帧鼠标轻微视差偏移（-1..1） */
  readonly parallaxX: number;
  readonly parallaxY: number;
}

export interface OrbitProjection {
  readonly earth: CelestialBodyProjection;
  readonly moon: CelestialBodyProjection;
  /** 按 depth 升序排列（先画远的，再画近的） */
  readonly orderedBodies: readonly [CelestialBodyProjection, CelestialBodyProjection];
  /** 椭圆轨道参数（用于绘制淡淡的虚线轨道弧） */
  readonly orbitCenterX: number;
  readonly orbitCenterY: number;
  readonly orbitRadiusX: number;
  readonly orbitRadiusY: number;
  readonly orbitTiltRad: number;
}

export interface CelestialThemeConfig {
  /** 用户背景色（#rrggbb），用于自动计算亮度与自适应墨色 */
  bgHex: string;
  /** 静默态整体浓度倍率（0.15..1.5，默认 1.0） */
  quietStrength: number;
  /** 活跃态色彩重量倍率（0.5..1.6，默认 1.0） */
  activeStrength: number;
  /** 字体族 */
  fontFamily?: string;
}

export interface CelestialRenderOptions extends CelestialThemeConfig {
  /** 来自 ZeroStateMachine 的透明系数（0 / 0.35 / 1） */
  stateOpacityFactor: number;
  /** 是否开启减少动态 */
  reducedMotion: boolean;
  /** 是否显示轨道辅助弧与轻微标签提示 */
  showOrbitGuide: boolean;
}
