import type { MachineInput, MachineOutput } from '../core/types.ts';

function hidden(token: number, matchedRule: 1 | 2, reason: string): MachineOutput {
  return {
    directive: 'stop-hidden', visible: false, shouldAnimate: false,
    opacityFactor: 0, speedFactor: 0, matchedRule, token, reason,
  };
}

export function evaluateMachine(input: MachineInput, token: number): MachineOutput {
  if (!input.enabled) return hidden(token, 1, 'disabled');
  if (!input.mounted) return hidden(token, 1, 'unmounted');
  if (!input.pageVisible) return hidden(token, 1, 'page-hidden');
  if (!input.sessionConfirmed) return hidden(token, 1, 'session-unconfirmed');
  const state = input.businessState;
  if (state === 'streaming' || state === 'reading') return hidden(token, 2, state);

  const composing = state === 'composing';
  const visible = { visible: true, token, opacityFactor: composing ? 0.35 : 1 };
  if (input.reducedMotion) {
    return {
      ...visible, directive: 'static-first', shouldAnimate: false,
      speedFactor: 0, matchedRule: 3, reason: 'reduced-motion',
    };
  }
  return {
    ...visible, directive: composing ? 'play-slow' : 'play-normal', shouldAnimate: true,
    speedFactor: composing ? 0.5 : 1, matchedRule: composing ? 4 : 5, reason: state,
  };
}

export interface MachineTimer {
  setTimeout(callback: () => void, ms: number): number;
  clearTimeout(id: number): void;
}

type Listener = (output: MachineOutput) => void;

export class ZeroStateMachine {
  private readonly listeners = new Set<Listener>();
  private readonly timer: MachineTimer;
  private readonly delay: number;
  private pending: number | null = null;
  private token = 0;
  private disposed = false;
  private input?: MachineInput;
  private output = hidden(0, 1, 'unmounted');

  constructor(options: { resumeDelayMs?: number; timer?: MachineTimer } = {}) {
    this.delay = options.resumeDelayMs ?? 120;
    this.timer = options.timer ?? {
      setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
      clearTimeout: id => globalThis.clearTimeout(id),
    };
  }

  subscribe(listener: Listener): () => void {
    if (!this.disposed) this.listeners.add(listener);
    if (this.input) listener(this.getSnapshot());
    return () => this.listeners.delete(listener);
  }

  getSnapshot(): MachineOutput {
    return { ...this.output };
  }

  update(input: MachineInput): MachineOutput {
    if (this.disposed) return this.getSnapshot();
    const initial = !this.input;
    const switched = this.input && input.sessionKey !== this.input.sessionKey;
    this.input = { ...input };
    this.cancelPending();
    if (initial || switched) this.token++;
    const next = evaluateMachine(input, this.token);
    if (!next.visible || initial || (!switched && this.output.visible)) {
      this.publish(next);
    } else {
      // 只有从隐藏恢复时才等待。先安排定时器，订阅者同步退场时也能将它取消。
      const token = this.token;
      const id = this.timer.setTimeout(() => {
        if (this.disposed || token !== this.token || this.pending !== id || !this.input) return;
        this.pending = null;
        this.publish(evaluateMachine(this.input, token));
      }, this.delay);
      this.pending = id;
      if (switched) this.publish(hidden(token, 1, 'session-switch'));
    }
    return this.getSnapshot();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelPending();
    this.publish(hidden(++this.token, 1, 'unmounted'));
    this.listeners.clear();
    this.input = undefined;
  }

  private cancelPending(): void {
    if (this.pending !== null) this.timer.clearTimeout(this.pending);
    this.pending = null;
  }

  private publish(output: MachineOutput): void {
    this.output = output;
    for (const listener of this.listeners) listener(this.getSnapshot());
  }
}
