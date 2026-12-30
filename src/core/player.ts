import type { DecodedFrameView, FrameAssetMeta, FrameSource, LoopMode, PlayerSnapshot } from './types.ts';

export interface FrameScheduler {
  now(): number;
  request(callback: (time: number) => void): number;
  cancel(id: number): void;
}

export type FrameCallback = (frame: DecodedFrameView, index: number, meta: FrameAssetMeta, wrapped: boolean) => void;

const browserScheduler: FrameScheduler = {
  now: () => performance.now(),
  request: callback => requestAnimationFrame(callback),
  cancel: id => cancelAnimationFrame(id),
};

export class FramePlayer {
  private readonly scheduler: FrameScheduler;
  private source: FrameSource | null = null;
  private callback: FrameCallback | null = null;
  private pending: number | null = null;
  private running = false;
  private lastTime = 0;
  private position = 0; // 单调递增的帧位置，保留小数部分
  private step = 0;
  private index = 0;
  private speed = 1;
  private mode: 'loop' | 'ping-pong' = 'loop';
  private loops = 0;
  private rafCallbacks = 0;
  private droppedFrames = 0;
  private wrapped = false;
  private lastDrawn = -1;

  constructor(scheduler: FrameScheduler = browserScheduler) {
    this.scheduler = scheduler;
  }

  // 素材所有权归调用方。切换时不自动播放，以免在隐藏状态绘制。
  setSource(source: FrameSource | null): void {
    this.pause();
    this.source = source;
    this.position = this.step = this.index = this.loops = 0;
    this.rafCallbacks = this.droppedFrames = 0;
    this.wrapped = false;
    this.lastDrawn = -1;
  }

  setFrameCallback(callback: FrameCallback | null): void {
    this.callback = callback;
    this.lastDrawn = -1;
  }

  play(force = false): void {
    const meta = this.source?.meta;
    if (!meta?.frameCount) return;
    if (!this.running && !meta.isStatic && meta.frameCount > 1 && this.speed > 0) {
      this.running = true;
      this.lastTime = this.scheduler.now();
    }
    this.draw(force);
    this.schedule();
  }

  pause(): void {
    if (this.running) this.advance(this.scheduler.now());
    this.running = false;
    if (this.pending !== null) this.scheduler.cancel(this.pending);
    this.pending = null;
  }

  seek(frame: number, force = true): void {
    if (!this.source || !Number.isFinite(frame)) return;
    this.index = Math.max(0, Math.min(this.source.meta.frameCount - 1, Math.trunc(frame)));
    this.position = this.step = this.index;
    this.lastTime = this.scheduler.now();
    this.wrapped = true;
    this.draw(force);
  }

  setSpeed(speed: number): void {
    if (!Number.isFinite(speed) || speed < 0) throw new RangeError('播放速度必须是非负有限数');
    if (speed === 0) this.pause();
    if (this.running) this.advance(this.scheduler.now());
    this.speed = speed;
  }

  setLoopMode(mode: LoopMode): void {
    if (mode === 'crossfade') throw new RangeError('V0.1 仅支持 loop 和 ping-pong');
    if (mode === this.mode) return;
    this.mode = mode;
    this.position = this.step = this.index;
    this.lastTime = this.scheduler.now();
  }

  getSnapshot(): PlayerSnapshot {
    return {
      isRunning: this.running, currentFrame: this.index, frameCount: this.source?.meta.frameCount ?? 0,
      loopCount: this.loops, speed: this.speed, loopMode: this.mode, rafCallbacks: this.rafCallbacks,
      droppedFrames: this.droppedFrames, frameWrapped: this.wrapped,
    };
  }

  dispose(): void {
    this.pause();
    this.source = null;
    this.callback = null;
  }

  private advance(now: number): void {
    if (now <= this.lastTime || !this.source) return;
    this.position += (now - this.lastTime) * this.speed * this.source.meta.fps / 1000;
    this.lastTime = now;
  }

  private schedule(): void {
    if (!this.running || this.pending !== null) return;
    const id = this.scheduler.request(time => {
      if (this.pending !== id || !this.running || !this.source) return;
      this.pending = null;
      this.rafCallbacks++;
      this.advance(time);
      const next = Math.floor(this.position + 1e-9);
      const delta = next - this.step;
      if (delta > 0) {
        const count = this.source.meta.frameCount;
        const ping = this.mode === 'ping-pong';
        const period = ping ? 2 * (count - 1) : count;
        const phase = next % period;
        const cycles = Math.floor(next / period) - Math.floor(this.step / period);
        this.loops += cycles;
        this.droppedFrames += delta - 1;
        this.wrapped = delta > 1 || cycles > 0 || (ping && phase === count);
        this.index = ping && phase >= count ? period - phase : phase;
        this.step = next;
        this.draw(false);
      }
      this.schedule();
    });
    this.pending = id;
  }

  private draw(force: boolean): void {
    if (!this.source || !this.callback || (!force && this.lastDrawn === this.index)) return;
    this.lastDrawn = this.index;
    this.callback(this.source.getFrame(this.index), this.index, this.source.meta, this.wrapped);
  }
}
