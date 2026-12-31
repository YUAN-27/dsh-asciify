import test from 'node:test';
import assert from 'node:assert/strict';
import { AsciifyConfigPopover } from '../src/plugin/config-popover.ts';
import { detectLocale, formatLocaleMessage, LOCALE_MESSAGES } from '../src/plugin/i18n.ts';
import { DEFAULT_CUSTOM_CONFIG } from '../src/custom/types.ts';

function createMiniDom() {
  const winListeners = new Map();
  const docListeners = new Map();

  class MiniElement {
    constructor(tagName) {
      this.tagName = tagName.toUpperCase();
      this.children = [];
      this.parentElement = null;
      this.attributes = new Map();
      this.dataset = {};
      this.style = {
        overflow: '',
        setProperty(k, v) {
          this[k] = v;
        },
      };
      this.listeners = new Map();
      this.className = '';
      this.id = '';
      this.textContent = '';
      this.title = '';
      this.type = '';
      this.value = '';
      this.min = '';
      this.max = '';
      this.step = '';
      this.hidden = false;
      this.disabled = false;
      this.inert = false;
      this.tabIndex = tagName === 'button' || tagName === 'input' ? 0 : -1;
      this.clientWidth = 346;
      this.clientHeight = 162;
      this.width = 0;
      this.height = 0;
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.body) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    append(...nodes) {
      for (const n of nodes) this.appendChild(n);
    }

    appendChild(node) {
      if (node.parentElement) node.remove();
      node.parentElement = this;
      this.children.push(node);
      return node;
    }

    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }

    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    setAttribute(k, v) {
      const str = String(v);
      this.attributes.set(k, str);
      if (k === 'id') this.id = str;
      if (k === 'tabindex') this.tabIndex = Number(str);
      if (k === 'inert') this.inert = true;
    }

    getAttribute(k) {
      return this.attributes.get(k) ?? null;
    }

    hasAttribute(k) {
      return this.attributes.has(k);
    }

    removeAttribute(k) {
      this.attributes.delete(k);
      if (k === 'inert') this.inert = false;
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }

    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }

    dispatchEvent(event) {
      const ev = { target: this, currentTarget: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...event };
      for (const fn of this.listeners.get(ev.type) ?? []) fn(ev);
      return ev;
    }

    click() {
      if (this.disabled) return;
      return this.dispatchEvent({ type: 'click' });
    }

    focus() {
      doc.activeElement = this;
    }

    getContext(kind) {
      if (kind !== '2d') return null;
      return {
        setTransform() {},
        fillStyle: '',
        fillRect() {},
        font: '',
        textAlign: 'left',
        textBaseline: 'top',
        fillText() {},
        beginPath() {},
        arc() {},
        fill() {},
        save() {},
        restore() {},
        drawImage() {},
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
        putImageData() {},
      };
    }

    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (matchesSelector(child, selector)) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] ?? null;
    }
  }

  function matchesSimple(el, part) {
    const s = part.trim();
    if (s.startsWith('.')) return el.className.split(/\s+/).includes(s.slice(1));
    if (s.startsWith('[role="')) {
      const role = s.slice(7, -2);
      return el.getAttribute('role') === role;
    }
    if (s.startsWith('button')) {
      if (el.tagName !== 'BUTTON') return false;
      if (s.includes(':not(:disabled)') && el.disabled) return false;
      return true;
    }
    if (s.startsWith('input')) {
      if (el.tagName !== 'INPUT') return false;
      if (s.includes(':not([type="hidden"])') && el.type === 'hidden') return false;
      if (s.includes(':not(:disabled)') && el.disabled) return false;
      return true;
    }
    if (s.startsWith('[tabindex]')) {
      return el.tabIndex >= 0;
    }
    return false;
  }

  function matchesSelector(el, selector) {
    return selector.split(',').some((part) => matchesSimple(el, part));
  }

  const body = new MiniElement('body');
  const doc = {
    body,
    documentElement: { lang: 'en-US' },
    activeElement: null,
    visibilityState: 'visible',
    hidden: false,
    createElement: (tag) => new MiniElement(tag),
    createElementNS: (_ns, tag) => new MiniElement(tag),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of docListeners.get(ev.type) ?? []) fn(ev);
    },
  };

  const win = {
    devicePixelRatio: 1,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchKeyDown(key, shiftKey = false) {
      const ev = {
        type: 'keydown',
        key,
        shiftKey,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
      };
      for (const fn of winListeners.get('keydown') ?? []) fn(ev);
      return ev;
    },
  };

  return { doc, win, MiniElement };
}

async function withMiniDom(fn) {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const env = createMiniDom();
  globalThis.document = env.doc;
  globalThis.window = env.win;
  try {
    return await fn(env);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
}

test('i18n covers matching zh and en keys and formats interpolation cleanly', () => {
  const zhKeys = Object.keys(LOCALE_MESSAGES.zh).sort();
  const enKeys = Object.keys(LOCALE_MESSAGES.en).sort();
  assert.deepEqual(zhKeys, enKeys);
  assert.equal(detectLocale('en-US'), 'en');
  assert.equal(detectLocale('zh-CN'), 'zh');
  assert.equal(formatLocaleMessage('en', 'statusReady', { w: 120, h: 90, frames: 24 }), 'Ready · 120×90 · 24 frames');
  assert.equal(formatLocaleMessage('zh', 'statusReady', { w: 120, h: 90, frames: 24 }), '就绪 · 120×90 · 24 帧');
});

test('AsciifyConfigPopover enforces modal focus trap, inert isolation, scroll lock, tablist keyboard nav, and focus restore', async () => {
  await withMiniDom(({ doc, win, MiniElement }) => {
    const appRoot = new MiniElement('div');
    const alreadyInert = new MiniElement('div');
    alreadyInert.inert = true;
    alreadyInert.setAttribute('inert', '');
    const triggerBtn = new MiniElement('button');
    appRoot.append(triggerBtn);
    doc.body.append(appRoot, alreadyInert);
    triggerBtn.focus();
    assert.equal(doc.activeElement, triggerBtn);

    let mode = 'celestial';
    const popover = new AsciifyConfigPopover({
      getMode: () => mode,
      getSavedAsset: () => null,
      isLight: () => false,
      getLocale: () => 'en',
      getWebglError: () => 'WebGL2 unavailable test notice',
      onModeChange: (next) => {
        mode = next;
      },
      onSaveAsset: async () => ({ ok: true }),
      onClearAsset: async () => {},
    });

    popover.open();
    assert.equal(popover.isOpen, true);
    assert.equal(doc.body.style.overflow, 'hidden');
    assert.equal(appRoot.inert, true);
    assert.equal(alreadyInert.inert, true);

    const panel = doc.body.querySelector('.dsh-asciify-panel');
    assert.equal(panel.getAttribute('role'), 'dialog');
    assert.equal(panel.getAttribute('aria-modal'), 'true');
    assert.equal(panel.querySelector('.dsh-af-title').textContent, 'Zero-State Backdrop');
    assert.equal(panel.querySelector('.dsh-af-warn-banner').textContent, 'WebGL2 unavailable test notice');

    // Initial focus lands on the active celestial tab
    const tabs = panel.querySelectorAll('[role="tab"]');
    assert.equal(tabs.length, 2);
    assert.equal(doc.activeElement, tabs[0]);
    assert.equal(tabs[0].getAttribute('aria-selected'), 'true');
    assert.equal(tabs[0].tabIndex, 0);
    assert.equal(tabs[1].tabIndex, -1);

    // ArrowRight on tablist switches mode to custom and moves focus to custom tab
    const tablist = panel.querySelector('[role="tablist"]');
    tablist.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
    assert.equal(mode, 'custom');
    assert.equal(doc.activeElement, tabs[1]);
    assert.equal(tabs[1].getAttribute('aria-selected'), 'true');

    // Shift+Tab from first focusable wraps to last focusable inside dialog
    const closeBtn = panel.querySelector('.dsh-af-close');
    closeBtn.focus();
    const wrapBack = win.dispatchKeyDown('Tab', true);
    assert.equal(wrapBack.defaultPrevented, true);
    assert.notEqual(doc.activeElement, closeBtn);
    assert.equal(panel.contains(doc.activeElement), true);

    // Escape closes dialog, restores overflow, restores appRoot inert (keeps alreadyInert), and restores trigger focus
    win.dispatchKeyDown('Escape');
    assert.equal(popover.isOpen, false);
    assert.equal(doc.body.style.overflow, '');
    assert.equal(appRoot.inert, false);
    assert.equal(alreadyInert.inert, true);
    assert.equal(doc.activeElement, triggerBtn);
  });
});

test('AsciifyConfigPopover surfaces QuotaExceededError warning without closing and keeps clear button available', async () => {
  await withMiniDom(async ({ doc }) => {
    const savedAsset = {
      id: 'a1',
      name: 'clip.mp4',
      width: 32,
      height: 24,
      fps: 12,
      frameCount: 2,
      durationMs: 2000,
      frames: [new Uint8Array(32 * 24 * 2), new Uint8Array(32 * 24 * 2)],
      config: { ...DEFAULT_CUSTOM_CONFIG },
      byteLength: 512 * 1024,
      createdAt: Date.now(),
    };

    const popover = new AsciifyConfigPopover({
      getMode: () => 'custom',
      getSavedAsset: () => savedAsset,
      isLight: () => false,
      getLocale: () => 'en',
      onModeChange: () => {},
      onSaveAsset: async () => ({ ok: false, reason: 'quota', message: 'QuotaExceededError' }),
      onClearAsset: async () => {},
    });

    popover.open();
    const panel = doc.body.querySelector('.dsh-asciify-panel');
    const saveBtn = panel.querySelector('.dsh-af-btn-primary');
    const clearBtn = panel.querySelector('.dsh-af-btn-danger');
    const statusEl = panel.querySelector('.dsh-af-status');

    saveBtn.click();
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(popover.isOpen, true);
    assert.equal(statusEl.dataset.tone, 'warn');
    assert.match(statusEl.textContent, /Storage quota exceeded/i);
    assert.equal(clearBtn.hidden, false);

    popover.close();
  });
});
