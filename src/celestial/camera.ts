import type {
  CameraSnapshot,
  CelestialBodyProjection,
  CelestialHitTarget,
  CelestialView,
  FlightDirection,
  OrbitProjection,
} from './types.ts';

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high));
const SURFACE_ZOOM = 11.5;
const LOG_ZOOM = Math.log(SURFACE_ZOOM);

/** 初始高空巡航位置：右上空域（x ≈ 72% 宽度，确保地球与右侧公转月球完整落在右上角），随后从右向左缓慢公转 */
export const INITIAL_PATROL_PHASE = 0.28;
/** 缓慢巡航角速度：约 62 秒匀速横穿整屏，左侧出去一半的同时右侧无缝衔接另一半 */
const PATROL_RATE = 0.016;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function smooth(t: number) {
  const u = clamp(t, 0, 1);
  return u * u * u * (10 + u * (6 * u - 15));
}

function wrapUnit(v: number): number {
  const r = v % 1;
  return r < 0 ? r + 1 : r;
}

export function computeCellEnvelope(seed: number, phase: number, importance: number): number {
  const jitter = seed - Math.floor(seed);
  const start = 0.42 * (1 - clamp(importance, 0, 1)) + 0.18 * jitter;
  const t = clamp((phase - start) / 0.4, 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * 现代简洁阻尼弹簧物理（含轻微随动惯性，无漫画高速线）：
 * - 默认：底部巨型拟真 ASCII 地球地平线，不覆盖原生鲸鱼
 * - 点击星体切换：仅点击到地球或月球时触发平滑惯性缩放，点击空白处不改变状态
 * - 无缝绕回：跨越左边界的同时在右边界同步衔接另一半（柱面无缝巡航），高度与轨迹完全对齐
 * - 记住位置：巡航中随时可点地球/月球重新放大，冻结并记住巡航位置
 */
export function projectOrbit(s: CameraSnapshot, width: number, height: number): OrbitProjection {
  const size = Math.max(1, Math.min(width, height));
  const angle = s.moonOrbitAngle;
  const depth = Math.sin(angle);

  const earthOrbitR = clamp(size * 0.148, 42, 126);
  const moonOrbitR = earthOrbitR * 0.295;
  const orbitTiltRad = -0.18;
  const baseX = Math.min(width * 0.22, earthOrbitR * 1.65);
  const baseY = baseX * 0.26;

  // 右→左柱面无缝巡航（周期严格等于视口宽度 width）：
  // 左侧移出多少像素，右侧同时精准衔接多少像素；且在 x=0 与 x=width 处高度与切线严格一致。
  const uWrap = wrapUnit(1 - wrapUnit(s.patrolPhase));
  const patrolX = uWrap * width;

  const skyArcLift = (0.5 - 0.5 * Math.cos(uWrap * Math.PI * 2)) * Math.min(height * 0.042, 34);
  const patrolY = Math.max(earthOrbitR + 22, Math.min(height * 0.245, 220)) - skyArcLift;

  // 连续指数缩放（无过冲下沉，完全靠临界阻尼弹簧速度提供丝滑运动惯性）
  const rawDistance = clamp(Math.log(Math.max(1, s.zoom)) / LOG_ZOOM, 0, 1);
  const earthApproach = clamp(rawDistance - s.bodyFocus, 0, 1);
  const moonApproach = clamp(s.bodyFocus, 0, 1);
  const closeRadius = Math.max(width * 0.83, height * 0.76);

  const earthZoom = Math.pow(closeRadius / earthOrbitR, earthApproach);
  const moonZoom = Math.pow(closeRadius / moonOrbitR, moonApproach);

  const orbitRadiusX = baseX * (1 + Math.max(0, earthZoom - 1) * 0.35);
  const orbitRadiusY = baseY * (1 + Math.max(0, earthZoom - 1) * 0.35);

  const u = Math.cos(angle) * baseX;
  const v = depth * baseY;
  const dx = u * Math.cos(orbitTiltRad) - v * Math.sin(orbitTiltRad);
  const dy = u * Math.sin(orbitTiltRad) + v * Math.cos(orbitTiltRad);

  const offsetX = size * 0.01 * s.parallaxX;
  const offsetY = size * 0.01 * s.parallaxY;

  const horizonY = height * 0.545 + size * 0.006 * s.parallaxY;
  const closeCenterX = width * 0.5 + offsetX;

  // 沿着连续球顶高度单调下滑/抬升，保证任何分辨率下地平线都不反弹、不跳变
  const eT = earthApproach;
  const earthR = Math.max(1, earthOrbitR * earthZoom);
  const earthTopStart = patrolY + offsetY - earthOrbitR;
  const earthTopEnd = horizonY;
  const earthX = mix(patrolX + offsetX, closeCenterX, eT);
  const earthY = mix(earthTopStart, earthTopEnd, eT) + earthR;

  const moonOrbitX = earthX + dx * (1 + Math.max(0, earthZoom - 1) * 0.4);
  const moonOrbitY = earthY + dy * (1 + Math.max(0, earthZoom - 1) * 0.4);
  const mT = moonApproach;
  const moonR = Math.max(1, moonOrbitR * moonZoom);
  const moonTopStart = moonOrbitY - moonOrbitR;
  const moonX = mix(moonOrbitX, closeCenterX, mT);
  const moonY = mix(moonTopStart, horizonY, mT) + moonR;

  const focusOutEarth = smooth(moonApproach / 0.72);
  const focusOutMoon = smooth(earthApproach / 0.62);

  const earth: CelestialBodyProjection = {
    id: 'earth',
    x: earthX,
    y: earthY,
    radius: earthR,
    depth: 0,
    yaw: s.earthYaw,
    pitch: mix(-0.34, 0.54, earthApproach) + 0.024 * s.parallaxY,
    visibility: 1 - focusOutEarth,
  };

  const moon: CelestialBodyProjection = {
    id: 'moon',
    x: moonX,
    y: moonY,
    radius: moonR,
    depth,
    yaw: s.moonYaw,
    pitch: mix(-0.08, 0.82, moonApproach) + 0.024 * s.parallaxY,
    visibility: 1 - focusOutMoon,
  };

  return {
    earth,
    moon,
    orderedBodies: depth < 0 ? [moon, earth] : [earth, moon],
    orbitCenterX: earthX,
    orbitCenterY: earthY,
    orbitRadiusX,
    orbitRadiusY,
    orbitTiltRad,
  };
}

export function hitTestCelestial(
  snapshot: CameraSnapshot,
  width: number,
  height: number,
  x: number,
  y: number
): CelestialHitTarget {
  const { orderedBodies } = projectOrbit(snapshot, width, height);
  // 巡航态支持左右边缘无缝穿屏的孪生体命中检测（点左侧那半或右侧那半都能准确命中）
  const wrapEnabled = snapshot.zoom < 2.2;
  for (let i = 1; i >= 0; i--) {
    const b = orderedBodies[i];
    const slop = snapshot.targetView === 'orbit' ? (b.id === 'moon' ? 1.32 : 1.12) : 1.0;
    const hitR = b.radius * slop;
    if (b.visibility <= 0.01 || hitR <= 0) continue;
    const dy = y - b.y;
    const dy2 = dy * dy;
    if (dy2 > hitR * hitR) continue;

    let dx = x - b.x;
    if (wrapEnabled && width > 0) {
      // 取周期 width 内的最短水平距离（兼容任意负偏移，覆盖跨越左右边界的半个星球）
      dx = ((((dx + width * 0.5) % width) + width) % width) - width * 0.5;
    }
    if (dx * dx + dy2 <= hitR * hitR) {
      return b.id;
    }
  }
  return 'space';
}

/**
 * 现代 UI 二阶阻尼弹簧（支持临界阻尼与微欠阻尼惯性，半隐式细分积分确保任意帧率稳定无发散）。
 * 改变目标时完整保留当前速度，自带真实质量惯性与柔和刹停。
 */
class InertiaSpring {
  value: number;
  target: number;
  velocity = 0;

  constructor(initial = 0) {
    this.value = initial;
    this.target = initial;
  }

  snap(val?: number): void {
    if (val !== undefined) this.target = val;
    this.value = this.target;
    this.velocity = 0;
  }

  get settled(): boolean {
    return Math.abs(this.value - this.target) < 0.0004 && Math.abs(this.velocity) < 0.0008;
  }

  advance(dt: number, omega: number, zeta = 1.0): void {
    if (dt <= 0) return;
    if (this.settled) {
      this.snap();
      return;
    }
    // 固定细步长积分（最大 4ms/步），保证弹簧手感在不同刷新率下完全一致
    const steps = Math.max(1, Math.ceil(dt / 0.004));
    const h = dt / steps;
    const k = omega * omega;
    const c = 2 * zeta * omega;
    for (let i = 0; i < steps; i++) {
      const accel = -k * (this.value - this.target) - c * this.velocity;
      this.velocity += accel * h;
      this.value += this.velocity * h;
    }
    if (this.settled) this.snap();
  }
}

export class CelestialCamera {
  private view: CelestialView;
  private target: CelestialView;
  private from: CelestialView;
  private direction: FlightDirection = 'none';
  private elapsed = 0;
  private patrolPhase = INITIAL_PATROL_PHASE;
  /** 巡航速率平滑跟随弹簧（缩放起止时巡航速度带惯性柔和启停，绝不顿挫） */
  private readonly driftSpeed = new InertiaSpring(0);
  /** 地球/月球位置二阶临界阻尼弹簧（zeta=1.0：起手利落、惯性滑行、零过冲柔顺刹停） */
  private readonly earthSpring: InertiaSpring;
  private readonly moonSpring: InertiaSpring;
  private readonly px = new InertiaSpring(0);
  private readonly py = new InertiaSpring(0);
  private startDistance = 0;

  constructor(initialView: CelestialView = 'earth-ambient', initialPatrolPhase = INITIAL_PATROL_PHASE) {
    this.from = this.view = this.target = initialView;
    this.patrolPhase = wrapUnit(initialPatrolPhase);
    this.earthSpring = new InertiaSpring(initialView === 'earth-ambient' ? 1 : 0);
    this.moonSpring = new InertiaSpring(initialView === 'moon-ambient' ? 1 : 0);
    this.driftSpeed.snap(initialView === 'orbit' ? PATROL_RATE : 0);
  }

  setPatrolPhase(phase: number): void {
    if (Number.isFinite(phase)) {
      this.patrolPhase = wrapUnit(phase);
    }
  }

  getPatrolPhase(): number {
    return this.patrolPhase;
  }

  setView(view: CelestialView): void {
    if (view === this.target) return;
    this.from = this.target;
    this.target = view;
    this.direction = view === 'orbit' ? 'out' : this.from === 'orbit' ? 'in' : 'lateral';
    this.earthSpring.target = view === 'earth-ambient' ? 1 : 0;
    this.moonSpring.target = view === 'moon-ambient' ? 1 : 0;
    this.startDistance = Math.max(
      0.001,
      Math.hypot(this.earthSpring.value - this.earthSpring.target, this.moonSpring.value - this.moonSpring.target)
    );
  }

  getView(): CelestialView {
    return this.target;
  }

  handleClick(x: number, y: number, width: number, height: number): CelestialView {
    const hit = hitTestCelestial(this.getSnapshot(), width, height, x, y);
    if (hit === 'space') {
      return this.target;
    }
    if (this.target === 'orbit') {
      this.setView(hit === 'moon' ? 'moon-ambient' : 'earth-ambient');
    } else if (
      (this.target === 'earth-ambient' && hit === 'earth') ||
      (this.target === 'moon-ambient' && hit === 'moon')
    ) {
      this.setView('orbit');
    } else {
      this.setView(hit === 'moon' ? 'moon-ambient' : 'earth-ambient');
    }
    return this.target;
  }

  setPointer(nx: number, ny: number): void {
    this.px.target = clamp(nx, -1, 1);
    this.py.target = clamp(ny, -1, 1);
  }

  step(dtSec: number): CameraSnapshot {
    const dt = Number.isFinite(dtSec) ? clamp(dtSec, 0, 0.05) : 0;
    this.elapsed += dt;

    // 温和视差弹簧（临界阻尼）
    this.px.advance(dt, 6.5, 1.0);
    this.py.advance(dt, 6.5, 1.0);

    // 主星体缩放转移弹簧（临界阻尼 omega=4.8, zeta=1.0：起手利落、中段惯性滑行、末端柔顺刹停零过冲）
    this.earthSpring.advance(dt, 4.8, 1.0);
    this.moonSpring.advance(dt, 4.8, 1.0);

    const settling = !this.earthSpring.settled || !this.moonSpring.settled;
    if (!settling) {
      this.view = this.target;
      this.direction = 'none';
    }

    // 巡航速度平滑惯性衔接：进入轨道态柔和加速至巡航速率，点击放大瞬间立即冻结记住当前位置
    const distance = clamp(this.earthSpring.value + this.moonSpring.value, 0, 1);
    if (this.target === 'orbit') {
      this.driftSpeed.target = PATROL_RATE * Math.pow(1 - distance, 1.6);
      this.driftSpeed.advance(dt, 5.0, 1.0);
      this.patrolPhase = wrapUnit(this.patrolPhase + dt * this.driftSpeed.value);
    } else {
      this.driftSpeed.snap(0);
    }

    return this.getSnapshot();
  }

  snap(): CameraSnapshot {
    this.px.snap();
    this.py.snap();
    this.earthSpring.snap();
    this.moonSpring.snap();
    this.driftSpeed.snap(this.target === 'orbit' ? PATROL_RATE : 0);
    this.view = this.target;
    this.direction = 'none';
    return this.getSnapshot();
  }

  getSnapshot(): CameraSnapshot {
    const rawDist = this.earthSpring.value + this.moonSpring.value;
    const zoom = Math.exp(LOG_ZOOM * clamp(rawDist, 0, 1));

    const settling = !this.earthSpring.settled || !this.moonSpring.settled;
    const remaining = Math.hypot(
      this.earthSpring.value - this.earthSpring.target,
      this.moonSpring.value - this.moonSpring.target
    );
    const flightProgress = settling ? clamp(1 - remaining / Math.max(0.001, this.startDistance), 0, 0.999) : 1;
    const speedMag = Math.hypot(this.earthSpring.velocity, this.moonSpring.velocity);
    // 仅作为惯性速度标量（用于星体轻倾角，不再绘制漫画高速线）
    const inertiaFactor = settling ? clamp(speedMag / 2.2, 0, 1) : 0;

    return {
      view: this.view,
      targetView: this.target,
      elapsedSec: this.elapsed,
      zoom,
      ambientWeight: smooth((clamp(zoom, 1, SURFACE_ZOOM) - 5.5) / (SURFACE_ZOOM - 5.5)),
      intensity: 1,
      bodyFocus: clamp(this.moonSpring.value, 0, 1),
      patrolPhase: this.patrolPhase,
      parallaxX: this.px.value,
      parallaxY: this.py.value,
      flightProgress,
      flightDirection: settling ? this.direction : 'none',
      flightFromView: this.from,
      warpSpeed: inertiaFactor,
      earthYaw: 1.87 + this.elapsed * 0.014,
      moonYaw: -0.06 + this.elapsed * 0.009,
      moonOrbitAngle: 0.25 + this.elapsed * 0.14,
      isSettling: settling,
    };
  }
}
