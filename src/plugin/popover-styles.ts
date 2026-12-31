export const POPOVER_CSS = `
.dsh-asciify-fab {
  position: absolute;
  right: 16px;
  bottom: 14px;
  z-index: 6;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.10);
  background: rgba(19, 20, 22, 0.56);
  color: rgba(244, 245, 247, 0.84);
  backdrop-filter: blur(8px);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  opacity: 0.16;
  transition: opacity 180ms ease, transform 160ms ease, background-color 160ms ease, border-color 160ms ease;
  font-family: 'JetBrains Mono', Consolas, monospace;
  font-size: 12px;
  padding: 0;
  pointer-events: auto;
  touch-action: manipulation;
}
.dsh-asciify-fab:hover,
.dsh-asciify-fab:focus-visible,
.dsh-asciify-fab[data-open="1"] {
  opacity: 0.94;
  background: rgba(24, 25, 28, 0.86);
  border-color: rgba(255, 255, 255, 0.18);
  transform: translateY(-1px);
}
.dsh-asciify-fab:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px #0a0b0d, 0 0 0 4px #5e6ad2;
}
.dsh-asciify-fab[data-light="1"] {
  background: rgba(255, 255, 255, 0.72);
  border-color: rgba(15, 20, 30, 0.12);
  color: rgba(18, 20, 24, 0.82);
}

.dsh-asciify-notice {
  position: absolute;
  right: 52px;
  bottom: 14px;
  z-index: 6;
  max-width: min(360px, calc(100% - 72px));
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid rgba(240, 179, 90, 0.34);
  background: rgba(22, 23, 26, 0.88);
  color: #f4e6cc;
  font-size: 11.5px;
  line-height: 1.4;
  pointer-events: auto;
  backdrop-filter: blur(8px);
}
.dsh-asciify-notice[data-light="1"] {
  background: rgba(255, 252, 245, 0.94);
  border-color: rgba(180, 115, 24, 0.28);
  color: #5a3c0c;
}
.dsh-asciify-notice-close {
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  padding: 0 2px;
  opacity: 0.72;
  font-size: 13px;
  line-height: 1;
}
.dsh-asciify-notice-close:hover {
  opacity: 1;
}

.dsh-asciify-backdrop {
  position: fixed;
  inset: 0;
  z-index: 9998;
  background: rgba(0, 0, 0, 0.52);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}
.dsh-asciify-panel {
  --af-bg: #131416;
  --af-surface: #0c0d0f;
  --af-card: rgba(255, 255, 255, 0.022);
  --af-elevated: #212327;
  --af-hover: rgba(255, 255, 255, 0.055);
  --af-border: rgba(255, 255, 255, 0.08);
  --af-divider: rgba(255, 255, 255, 0.055);
  --af-text: #f4f5f7;
  --af-text-2: #9ba1ae;
  --af-text-3: #686e7b;
  --af-accent: #5e6ad2;
  --af-accent-soft: rgba(94, 106, 210, 0.24);
  --af-primary-bg: #f4f5f7;
  --af-primary-fg: #0b0c0e;
  --af-danger: #f06a6a;
  --af-warn: #ebb45b;
  --af-track: rgba(255, 255, 255, 0.12);
  color-scheme: dark;
  width: min(376px, calc(100vw - 32px));
  max-height: calc(100vh - 40px);
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  border-radius: 12px;
  box-sizing: border-box;
  border: 1px solid var(--af-border);
  background: var(--af-bg);
  color: var(--af-text);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06), 0 24px 64px -12px rgba(0, 0, 0, 0.78), 0 0 0 1px rgba(0, 0, 0, 0.45);
  font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-size: 12.5px;
  line-height: 1.45;
  -webkit-font-smoothing: antialiased;
  display: flex;
  flex-direction: column;
}
.dsh-asciify-panel[data-light="1"] {
  --af-bg: #ffffff;
  --af-surface: #f4f5f7;
  --af-card: #fafbfc;
  --af-elevated: #ffffff;
  --af-hover: rgba(15, 20, 30, 0.045);
  --af-border: rgba(15, 20, 30, 0.09);
  --af-divider: rgba(15, 20, 30, 0.065);
  --af-text: #121418;
  --af-text-2: #575e6b;
  --af-text-3: #868e9c;
  --af-accent: #5e6ad2;
  --af-accent-soft: rgba(94, 106, 210, 0.16);
  --af-primary-bg: #121418;
  --af-primary-fg: #ffffff;
  --af-danger: #d63c3c;
  --af-warn: #a16207;
  --af-track: rgba(15, 20, 30, 0.14);
  color-scheme: light;
  box-shadow: 0 20px 52px -12px rgba(15, 20, 30, 0.18), 0 0 0 1px rgba(15, 20, 30, 0.04);
}
.dsh-asciify-panel:focus {
  outline: none;
}
.dsh-asciify-panel button,
.dsh-asciify-panel input {
  font-family: inherit;
  touch-action: manipulation;
}
.dsh-asciify-panel button:focus-visible,
.dsh-asciify-panel input:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--af-bg), 0 0 0 3.5px var(--af-accent);
}

.dsh-af-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px 11px;
  border-bottom: 1px solid var(--af-divider);
}
.dsh-af-title-wrap {
  display: flex;
  align-items: baseline;
  gap: 7px;
  min-width: 0;
}
.dsh-af-title {
  margin: 0;
  font-weight: 560;
  font-size: 13px;
  letter-spacing: -0.01em;
  color: var(--af-text);
}
.dsh-af-brand {
  font-family: 'JetBrains Mono', ui-monospace, Consolas, monospace;
  font-size: 10.5px;
  color: var(--af-text-3);
  letter-spacing: 0.01em;
}
.dsh-af-close {
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--af-text-3);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
  transition: background-color 140ms ease, color 140ms ease;
}
.dsh-af-close:hover {
  background: var(--af-hover);
  color: var(--af-text);
}

.dsh-af-body {
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.dsh-af-warn-banner {
  padding: 8px 10px;
  border-radius: 7px;
  border: 1px solid rgba(235, 180, 91, 0.32);
  background: rgba(235, 180, 91, 0.10);
  color: var(--af-warn);
  font-size: 11.5px;
  line-height: 1.45;
}

.dsh-af-seg {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
  padding: 2px;
  border-radius: 8px;
  background: var(--af-surface);
  border: 1px solid var(--af-divider);
}
.dsh-af-seg button {
  height: 28px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--af-text-2);
  border-radius: 6px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
  letter-spacing: -0.005em;
  transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
}
.dsh-af-seg button:hover:not([data-active="1"]) {
  color: var(--af-text);
}
.dsh-af-seg button[data-active="1"] {
  background: var(--af-elevated);
  border-color: var(--af-border);
  color: var(--af-text);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.28);
}

.dsh-af-celestial-note {
  padding: 12px 13px;
  border-radius: 8px;
  background: var(--af-card);
  border: 1px solid var(--af-divider);
  color: var(--af-text-2);
  font-size: 12px;
  line-height: 1.55;
}
.dsh-af-celestial-note strong {
  display: block;
  color: var(--af-text);
  font-weight: 520;
  margin-bottom: 3px;
}

.dsh-af-media-card {
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--af-border);
  background: var(--af-surface);
  transition: border-color 140ms ease, box-shadow 140ms ease;
}
.dsh-af-media-card[data-drag="1"] {
  border-color: var(--af-accent);
  box-shadow: 0 0 0 2px var(--af-accent-soft);
}
.dsh-af-preview-wrap {
  position: relative;
  background: #090a0c;
}
.dsh-asciify-panel[data-light="1"] .dsh-af-preview-wrap {
  background: #f7f8fa;
}
.dsh-af-preview {
  display: block;
  width: 100%;
  height: 162px;
}
.dsh-af-badge {
  position: absolute;
  left: 8px;
  bottom: 8px;
  font-family: 'JetBrains Mono', ui-monospace, Consolas, monospace;
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  padding: 2px 7px;
  border-radius: 5px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(12, 13, 16, 0.78);
  color: #cfd4de;
  backdrop-filter: blur(6px);
  pointer-events: none;
}
.dsh-asciify-panel[data-light="1"] .dsh-af-badge {
  border-color: rgba(15, 20, 30, 0.08);
  background: rgba(255, 255, 255, 0.84);
  color: #3a404c;
}
.dsh-af-filebar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  border-top: 1px solid var(--af-divider);
  background: var(--af-bg);
}
.dsh-af-filename {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  color: var(--af-text-2);
}
.dsh-af-filename[data-has="1"] {
  color: var(--af-text);
  font-weight: 480;
}
.dsh-af-upload-btn {
  flex-shrink: 0;
  height: 24px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid var(--af-border);
  background: var(--af-elevated);
  color: var(--af-text);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease;
}
.dsh-af-upload-btn:hover {
  border-color: rgba(255, 255, 255, 0.16);
  background: var(--af-hover);
}
.dsh-asciify-panel[data-light="1"] .dsh-af-upload-btn:hover {
  border-color: rgba(15, 20, 30, 0.2);
}

.dsh-af-tip {
  font-size: 11px;
  line-height: 1.5;
  color: var(--af-text-3);
  margin: -3px 1px 0;
}
.dsh-af-storage {
  font-family: 'JetBrains Mono', ui-monospace, Consolas, monospace;
  font-size: 10.5px;
  color: var(--af-text-3);
  margin: -4px 1px 0;
}

.dsh-af-group {
  border-radius: 8px;
  border: 1px solid var(--af-divider);
  background: var(--af-card);
  overflow: hidden;
}
.dsh-af-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 38px;
  padding: 6px 11px;
  box-sizing: border-box;
}
.dsh-af-row + .dsh-af-row {
  border-top: 1px solid var(--af-divider);
}
.dsh-af-row[hidden] {
  display: none;
}
.dsh-af-row-meta {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.dsh-af-label {
  font-size: 12px;
  font-weight: 480;
  color: var(--af-text);
  white-space: nowrap;
}
.dsh-af-sub {
  font-size: 10.5px;
  color: var(--af-text-3);
  white-space: nowrap;
}
.dsh-af-num {
  min-width: 24px;
  text-align: right;
  font-family: 'JetBrains Mono', ui-monospace, Consolas, monospace;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  color: var(--af-text-2);
}

.dsh-af-mini-seg {
  display: inline-flex;
  align-items: center;
  gap: 1px;
  padding: 2px;
  border-radius: 6px;
  background: var(--af-surface);
  border: 1px solid var(--af-divider);
}
.dsh-af-mini-seg button {
  height: 22px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 4.5px;
  background: transparent;
  color: var(--af-text-2);
  font-size: 11.5px;
  font-weight: 480;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
}
.dsh-af-mini-seg button:hover:not([data-active="1"]) {
  color: var(--af-text);
}
.dsh-af-mini-seg button[data-active="1"] {
  background: var(--af-elevated);
  border-color: var(--af-border);
  color: var(--af-text);
}

.dsh-af-switch {
  position: relative;
  flex-shrink: 0;
  width: 30px;
  height: 17px;
  padding: 0;
  border-radius: 999px;
  border: 1px solid var(--af-border);
  background: var(--af-surface);
  cursor: pointer;
  transition: background-color 160ms ease, border-color 160ms ease, opacity 160ms ease;
}
.dsh-af-switch::after {
  content: '';
  position: absolute;
  top: 1px;
  left: 1px;
  width: 13px;
  height: 13px;
  border-radius: 999px;
  background: var(--af-text-2);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
  transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), background-color 160ms ease;
}
.dsh-af-switch[data-active="1"] {
  background: var(--af-accent);
  border-color: transparent;
}
.dsh-af-switch[data-active="1"]::after {
  transform: translateX(13px);
  background: #ffffff;
}
.dsh-af-switch:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.dsh-af-range {
  -webkit-appearance: none;
  appearance: none;
  flex: 1;
  min-width: 80px;
  height: 18px;
  background: transparent;
  cursor: pointer;
  margin: 0;
}
.dsh-af-range::-webkit-slider-runnable-track {
  height: 2px;
  border-radius: 999px;
  background: linear-gradient(
    to right,
    var(--af-accent) 0%,
    var(--af-accent) var(--af-pct, 40%),
    var(--af-track) var(--af-pct, 40%),
    var(--af-track) 100%
  );
}
.dsh-af-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 12px;
  height: 12px;
  margin-top: -5px;
  border-radius: 999px;
  background: #f4f5f7;
  border: 1px solid rgba(0, 0, 0, 0.25);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.45);
  transition: transform 120ms ease;
}
.dsh-af-range:hover::-webkit-slider-thumb {
  transform: scale(1.12);
}
.dsh-asciify-panel[data-light="1"] .dsh-af-range::-webkit-slider-thumb {
  background: #ffffff;
  border-color: rgba(15, 20, 30, 0.24);
  box-shadow: 0 1px 3px rgba(15, 20, 30, 0.2);
}

.dsh-af-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-top: 1px solid var(--af-divider);
  background: var(--af-surface);
}
.dsh-af-status {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--af-text-3);
}
.dsh-af-status[data-tone="warn"] {
  color: var(--af-warn);
  white-space: normal;
}
.dsh-af-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.dsh-af-btn {
  height: 28px;
  padding: 0 11px;
  border-radius: 6px;
  border: 1px solid var(--af-border);
  background: transparent;
  color: var(--af-text-2);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease, opacity 140ms ease;
}
.dsh-af-btn:hover:not(:disabled) {
  background: var(--af-hover);
  color: var(--af-text);
}
.dsh-af-btn-danger:hover:not(:disabled) {
  color: var(--af-danger);
  border-color: rgba(240, 106, 106, 0.35);
}
.dsh-af-btn-primary {
  background: var(--af-primary-bg);
  color: var(--af-primary-fg);
  border-color: transparent;
  font-weight: 560;
}
.dsh-af-btn-primary:hover:not(:disabled) {
  background: var(--af-primary-bg);
  color: var(--af-primary-fg);
  opacity: 0.9;
}
.dsh-af-btn:disabled {
  opacity: 0.36;
  cursor: not-allowed;
}

@media (prefers-reduced-motion: reduce) {
  .dsh-asciify-fab,
  .dsh-asciify-panel * {
    transition: none !important;
  }
}
`;
