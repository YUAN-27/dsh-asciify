export const NATIVE_APPEAR_MS = 480;
export const NATIVE_DISSOLVE_MS = 520;
export const GATHER_APPEAR_MS = 820;
export const GATHER_DISSOLVE_MS = 920;
export const STAR_LEAVE_MS = 300;
export const SUBJECT_LEAVE_MS = 440;
export const JANK_SINGLE_MS = 64;
export const JANK_PAIR_MS = 40;

export function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(0.0001, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function computeTargetPlayMs(durationMs: number): number {
  const singleMs = Math.max(800, durationMs);
  const desired = singleMs <= 2400 ? singleMs * 2 : singleMs;
  return Math.max(3400, Math.min(6200, desired));
}

export function computeCustomFrameIndex(
  nowMs: number,
  startMs: number,
  fps: number,
  frameCount: number
): number {
  if (frameCount <= 1) return 0;
  const elapsedSec = Math.max(0, (nowMs - startMs) / 1000);
  return Math.floor(elapsedSec * fps) % frameCount;
}

export function computeAppearStarOpacity(
  starfieldEnabled: boolean,
  appear: number,
  useGather: boolean
): number {
  if (!starfieldEnabled || appear >= 0.999) return 0;
  return 1 - smoothstep01(useGather ? 0.04 : 0.0, useGather ? 0.68 : 0.78, appear);
}

export function computeDissolveStarOpacity(
  keepStarfield: boolean,
  dissolveRaw: number,
  useGather: boolean
): number {
  if (!keepStarfield) return 0;
  return smoothstep01(useGather ? 0.3 : 0.16, 1.0, dissolveRaw);
}

/** 主线程卡顿护盾：检测离开空态瞬间是否阻塞，必要时让出 rAF 交给合成线程 WAAPI */
export class LeaveJankGuard {
  private readonly launchTs: number;
  private readonly hasWaapi: boolean;
  private firstTs = 0;
  private prevTs = 0;
  private slowStreak = 0;

  constructor(launchTs: number, hasWaapi: boolean) {
    this.launchTs = launchTs;
    this.hasWaapi = hasWaapi;
  }

  shouldYield(now: number): boolean {
    if (this.firstTs === 0) {
      if (this.hasWaapi && now - this.launchTs > 120) return true;
      this.firstTs = now;
      this.prevTs = now;
      return false;
    }
    const dt = now - this.prevTs;
    this.prevTs = now;
    if (dt > JANK_SINGLE_MS) return true;
    if (dt > JANK_PAIR_MS) {
      if (++this.slowStreak >= 2) return true;
    } else {
      this.slowStreak = 0;
    }
    return false;
  }
}
