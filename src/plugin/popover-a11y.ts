const FOCUSABLE_SELECTOR =
  'button:not(:disabled), input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])';

function isElementVisible(el: HTMLElement, boundary: HTMLElement): boolean {
  let cur: HTMLElement | null = el;
  while (cur) {
    if (cur.hidden) return false;
    if (cur.style?.display === 'none' || cur.style?.visibility === 'hidden') return false;
    if (cur === boundary) break;
    cur = cur.parentElement;
  }
  return true;
}

export function getFocusableElements(panel: HTMLElement): HTMLElement[] {
  const nodes = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter((el) => isElementVisible(el, panel) && el.tabIndex >= 0);
}

/**
 * 模态弹层无障碍生命周期管理：
 * - 自动保存触发焦点，打开时聚焦弹层内首个可交互元素，关闭时精准恢复焦点
 * - 严格拦截 Tab / Shift+Tab 实现 Focus Trap
 * - 锁定 body 背景滚动，并为背景兄弟节点设置 inert（关闭时仅还原由本实例设置的 inert）
 */
export class DialogA11yController {
  private panel: HTMLElement | null = null;
  private previouslyFocused: HTMLElement | null = null;
  private prevBodyOverflow: string | null = null;
  private inertSiblings: HTMLElement[] = [];

  activate(backdrop: HTMLElement, panel: HTMLElement, initialFocus?: HTMLElement | null): void {
    this.panel = panel;
    this.previouslyFocused = (document.activeElement as HTMLElement | null) ?? null;

    if (document.body) {
      this.prevBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';

      this.inertSiblings = [];
      for (const child of Array.from(document.body.children)) {
        if (child === backdrop) continue;
        const el = child as HTMLElement & { inert?: boolean };
        if (!el.inert && !el.hasAttribute('inert')) {
          el.inert = true;
          el.setAttribute('inert', '');
          this.inertSiblings.push(el);
        }
      }
    }

    const focusTarget =
      (initialFocus && isElementVisible(initialFocus, panel) ? initialFocus : null) ??
      getFocusableElements(panel)[0] ??
      panel;
    try {
      focusTarget.focus({ preventScroll: true });
    } catch {
      focusTarget.focus();
    }
  }

  handleTabKey(e: KeyboardEvent): void {
    if (e.key !== 'Tab' || !this.panel) return;
    const focusables = getFocusableElements(this.panel);
    if (focusables.length === 0) {
      e.preventDefault();
      this.panel.focus();
      return;
    }

    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    const inside = Boolean(active && this.panel.contains(active));

    if (e.shiftKey) {
      if (!inside || active === first || active === this.panel) {
        e.preventDefault();
        last.focus();
      }
    } else if (!inside || active === last) {
      e.preventDefault();
      first.focus();
    }
  }

  deactivate(): void {
    for (const el of this.inertSiblings) {
      const target = el as HTMLElement & { inert?: boolean };
      target.inert = false;
      target.removeAttribute('inert');
    }
    this.inertSiblings = [];

    if (document.body && this.prevBodyOverflow !== null) {
      document.body.style.overflow = this.prevBodyOverflow;
      this.prevBodyOverflow = null;
    }

    const prev = this.previouslyFocused;
    this.previouslyFocused = null;
    this.panel = null;
    if (prev && prev.isConnected && typeof prev.focus === 'function') {
      try {
        prev.focus({ preventScroll: true });
      } catch {
        prev.focus();
      }
    }
  }
}

/** 为 role="tablist" 绑定 WAI-ARIA 方向键（ArrowLeft / ArrowRight / Home / End）漫游焦点 */
export function wireTablistKeyboard(
  tablist: HTMLElement,
  tabs: readonly HTMLButtonElement[],
  onSelect: (index: number) => void
): void {
  tablist.addEventListener('keydown', (e: KeyboardEvent) => {
    const idx = tabs.indexOf(document.activeElement as HTMLButtonElement);
    if (idx < 0) return;

    let nextIdx = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = (idx + 1) % tabs.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx = (idx - 1 + tabs.length) % tabs.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = tabs.length - 1;
    }

    if (nextIdx >= 0 && nextIdx !== idx) {
      e.preventDefault();
      onSelect(nextIdx);
      tabs[nextIdx].focus();
    }
  });
}
