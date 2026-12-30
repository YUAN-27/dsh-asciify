import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateMachine, ZeroStateMachine } from '../src/state/machine.ts';

const idle = {
  enabled: true, mounted: true, pageVisible: true, sessionConfirmed: true,
  sessionKey: 'A', reducedMotion: false, businessState: 'idle-zero',
};

test('five rules resolve visibility, reduced motion and composing conflicts in order', () => {
  function check(patch, expected) {
    const out = evaluateMachine({ ...idle, ...patch }, 42);
    assert.deepEqual([out.matchedRule, out.directive, out.opacityFactor, out.speedFactor], expected);
    assert.equal(out.visible, out.opacityFactor > 0);
    assert.equal(out.shouldAnimate, out.speedFactor > 0);
    assert.equal(out.token, 42);
  }
  for (const key of ['enabled', 'mounted', 'pageVisible', 'sessionConfirmed']) {
    check({ [key]: false, businessState: 'reading', reducedMotion: true }, [1, 'stop-hidden', 0, 0]);
  }
  for (const businessState of ['streaming', 'reading']) {
    check({ businessState, reducedMotion: true }, [2, 'stop-hidden', 0, 0]);
  }
  check({ reducedMotion: true }, [3, 'static-first', 1, 0]);
  check({ reducedMotion: true, businessState: 'composing' }, [3, 'static-first', 0.35, 0]);
  check({ businessState: 'composing' }, [4, 'play-slow', 0.35, 0.5]);
  check({}, [5, 'play-normal', 1, 1]);
});

function setup() {
  const jobs = new Map(), events = [];
  let id = 0;
  const machine = new ZeroStateMachine({ timer: {
    setTimeout(fn, ms) {
      assert.equal(ms, 120);
      const key = id++;
      jobs.set(key, () => {
        jobs.delete(key);
        fn();
      });
      return key;
    },
    clearTimeout(key) { jobs.delete(key); },
  } });
  machine.subscribe(out => events.push(out));
  machine.update(idle);
  function pending() {
    assert.equal(jobs.size, 1);
    return [...jobs.values()][0];
  }
  return { machine, events, jobs, pending };
}

test('exit is synchronous, recovery debounced, late resume after stop ignored', () => {
  const { machine, events, jobs, pending } = setup();
  assert.equal(events.at(-1).directive, 'play-normal');
  machine.update({ ...idle, businessState: 'composing' });
  assert.equal(events.at(-1).directive, 'play-slow');
  machine.update({ ...idle, businessState: 'streaming' });
  assert.equal(events.at(-1).visible, false);
  assert.equal(jobs.size, 0);
  machine.update(idle);
  assert.equal(machine.getSnapshot().visible, false);
  const late = pending();
  machine.update({ ...idle, pageVisible: false });
  late();
  assert.equal(events.at(-1).reason, 'page-hidden');
  assert.equal(jobs.size, 0);
  machine.update(idle);
  pending()();
  assert.equal(events.at(-1).directive, 'play-normal');
});

test('switch hides synchronously, invalidates stale tokens, dispose blocks pending work', () => {
  const { machine, events, pending } = setup();
  let stale;
  for (let i = 1; i <= 20; i++) {
    const old = machine.getSnapshot().token;
    machine.update({ ...idle, sessionKey: String(i) });
    assert.equal(events.at(-1).token, old + 1);
    stale?.();
    assert.equal(machine.getSnapshot().visible, false);
    stale = pending();
  }
  stale();
  assert.equal(machine.getSnapshot().visible, true);
  machine.update(idle);
  const last = pending();
  machine.dispose();
  last();
  assert.equal(machine.getSnapshot().visible, false);
});
