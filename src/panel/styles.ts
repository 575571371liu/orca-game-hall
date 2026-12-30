export const PANEL_CSS = `
:root {
  --gh-wood-bg: color-mix(in srgb, var(--orca-card) 82%, #c9975b 18%);
  --gh-wood-grid: color-mix(in srgb, var(--orca-foreground) 42%, transparent);
  --gh-card-red: #d13438;
  --gh-card-ink: #1b1f24;
  --gh-card-face: #fafafa;
  --gh-win-ring: #f59e0b;
}

html.dark {
  --gh-wood-bg: color-mix(in srgb, var(--orca-card) 86%, #8c6334 14%);
  --gh-wood-grid: color-mix(in srgb, var(--orca-foreground) 34%, transparent);
  --gh-card-red: #ef4444;
  --gh-card-ink: #18181b;
  --gh-card-face: #f4f4f5;
}

html[data-compact="true"] {
  --gh-wood-bg: var(--orca-card);
  --gh-wood-grid: var(--orca-border);
  --gh-card-red: var(--orca-foreground);
  --gh-card-ink: var(--orca-foreground);
  --gh-card-face: var(--orca-card);
  --gh-win-ring: var(--orca-primary);
}

* {
  box-sizing: border-box;
}

html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  background: var(--orca-background);
  color: var(--orca-foreground);
  font-family: var(--orca-font-sans, system-ui, -apple-system, sans-serif);
  font-size: 12px;
  line-height: 1.45;
  overflow: hidden;
  user-select: none;
}

.gh-shell {
  display: flex;
  flex-direction: column;
  height: 100vh;
  width: 100%;
}

.gh-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--orca-border);
  background: var(--orca-card);
  flex-shrink: 0;
}

.gh-title-group {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.gh-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--orca-muted-foreground);
  flex-shrink: 0;
}
.gh-dot.connected { background: #22c55e; }
.gh-dot.hosting { background: var(--orca-primary); }
.gh-dot.warning { background: #f59e0b; }
.gh-dot.error { background: var(--orca-destructive); }
html[data-compact="true"] .gh-dot.connected,
html[data-compact="true"] .gh-dot.hosting {
  background: var(--orca-muted-foreground);
}

.gh-title {
  font-weight: 600;
  font-size: 13px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.gh-topbar-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.gh-main {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

html[data-compact="true"] .gh-main {
  padding: 6px;
  gap: 6px;
  font-family: var(--orca-font-mono, ui-monospace, monospace);
  font-size: 11px;
}

.gh-card {
  background: var(--orca-card);
  border: 1px solid var(--orca-border);
  border-radius: var(--orca-radius, 6px);
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

html[data-compact="true"] .gh-card {
  padding: 7px;
  gap: 6px;
  border-radius: 3px;
}

.gh-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.gh-section-title {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--orca-muted-foreground);
}

.gh-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.gh-row-nowrap {
  display: flex;
  align-items: center;
  gap: 6px;
}

.gh-grow {
  flex: 1;
  min-width: 0;
}

.gh-muted {
  color: var(--orca-muted-foreground);
  font-size: 11px;
}

.gh-mono {
  font-family: var(--orca-font-mono, ui-monospace, monospace);
}

.gh-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 600;
  background: var(--orca-muted);
  color: var(--orca-muted-foreground);
  border: 1px solid var(--orca-border);
  white-space: nowrap;
}

.gh-badge.accent {
  background: color-mix(in srgb, var(--orca-primary) 16%, transparent);
  color: var(--orca-primary);
  border-color: color-mix(in srgb, var(--orca-primary) 35%, transparent);
}

.gh-badge.success {
  background: color-mix(in srgb, #22c55e 16%, transparent);
  color: #16a34a;
  border-color: color-mix(in srgb, #22c55e 35%, transparent);
}

html.dark .gh-badge.success { color: #4ade80; }

.gh-badge.warn {
  background: color-mix(in srgb, #f59e0b 16%, transparent);
  color: #d97706;
  border-color: color-mix(in srgb, #f59e0b 35%, transparent);
}

html.dark .gh-badge.warn { color: #fbbf24; }

html[data-compact="true"] .gh-badge.accent,
html[data-compact="true"] .gh-badge.success,
html[data-compact="true"] .gh-badge.warn {
  background: var(--orca-muted);
  color: var(--orca-foreground);
  border-color: var(--orca-border);
}

.gh-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 5px 9px;
  border-radius: var(--orca-radius, 5px);
  border: 1px solid var(--orca-border);
  background: var(--orca-secondary);
  color: var(--orca-secondary-foreground);
  font: inherit;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: opacity 0.12s ease, background 0.12s ease;
}

.gh-btn:hover:not(:disabled) {
  background: var(--orca-accent);
  color: var(--orca-accent-foreground);
}

.gh-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.gh-btn.primary {
  background: var(--orca-primary);
  color: var(--orca-primary-foreground);
  border-color: transparent;
}

.gh-btn.primary:hover:not(:disabled) {
  opacity: 0.9;
  background: var(--orca-primary);
  color: var(--orca-primary-foreground);
}

.gh-btn.danger {
  background: transparent;
  color: var(--orca-destructive);
  border-color: color-mix(in srgb, var(--orca-destructive) 45%, transparent);
}

.gh-btn.danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--orca-destructive) 14%, transparent);
}

.gh-btn.ghost {
  background: transparent;
  border-color: transparent;
  color: var(--orca-muted-foreground);
  padding: 3px 6px;
}

.gh-btn.ghost:hover:not(:disabled) {
  background: var(--orca-accent);
  color: var(--orca-foreground);
}

.gh-btn.sm {
  padding: 3px 7px;
  font-size: 11px;
}

.gh-input, .gh-select {
  width: 100%;
  min-width: 0;
  padding: 5px 8px;
  border-radius: var(--orca-radius, 5px);
  border: 1px solid var(--orca-input, var(--orca-border));
  background: var(--orca-background);
  color: var(--orca-foreground);
  font: inherit;
  font-size: 12px;
  outline: none;
}

.gh-input:focus, .gh-select:focus {
  border-color: var(--orca-ring, var(--orca-primary));
}

.gh-error-banner {
  padding: 7px 9px;
  border-radius: var(--orca-radius, 5px);
  background: color-mix(in srgb, var(--orca-destructive) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--orca-destructive) 40%, transparent);
  color: var(--orca-destructive);
  font-size: 11px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.gh-invite-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 5px 7px;
  border-radius: 4px;
  background: var(--orca-background);
  border: 1px solid var(--orca-border);
}

.gh-invite-code {
  font-family: var(--orca-font-mono, ui-monospace, monospace);
  font-size: 11px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  user-select: text;
}

.gh-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.gh-room-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 8px;
  border-radius: var(--orca-radius, 5px);
  border: 1px solid var(--orca-border);
  background: var(--orca-background);
}

.gh-seat-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
  gap: 6px;
}

.gh-seat-card {
  padding: 7px 8px;
  border-radius: var(--orca-radius, 5px);
  border: 1px solid var(--orca-border);
  background: var(--orca-background);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.gh-seat-card.me {
  border-color: var(--orca-primary);
}

.gh-seat-card.turn {
  box-shadow: 0 0 0 1px #f59e0b;
  border-color: #f59e0b;
}

/* ==================== Gomoku Board ==================== */

.gh-gomoku-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.gh-gomoku-svg {
  width: 100%;
  max-width: 390px;
  aspect-ratio: 1 / 1;
  background: var(--gh-wood-bg);
  border: 1px solid var(--orca-border);
  border-radius: var(--orca-radius, 6px);
  display: block;
  touch-action: manipulation;
}

.gh-gomoku-cell {
  cursor: pointer;
}

.gh-gomoku-cell .gh-ghost {
  opacity: 0;
  transition: opacity 0.08s ease;
}

.gh-gomoku-cell:hover .gh-ghost {
  opacity: 0.45;
}

/* ==================== Dou Dizhu Table ==================== */

.gh-ddz-table {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.gh-ddz-opponents {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.gh-ddz-stage {
  min-height: 76px;
  padding: 8px;
  border-radius: var(--orca-radius, 6px);
  background: var(--orca-background);
  border: 1px dashed var(--orca-border);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
}

.gh-cards-inline {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 3px;
}

.gh-mini-card {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  height: 30px;
  padding: 0 4px;
  border-radius: 4px;
  border: 1px solid var(--orca-border);
  background: var(--gh-card-face);
  color: var(--gh-card-ink);
  font-weight: 700;
  font-size: 11px;
  font-family: var(--orca-font-mono, ui-monospace, monospace);
}

.gh-mini-card.red {
  color: var(--gh-card-red);
}

.gh-mini-card.back {
  background: var(--orca-muted);
  color: var(--orca-muted-foreground);
}

.gh-hand-wrap {
  padding: 12px 6px 4px;
  border-radius: var(--orca-radius, 6px);
  background: var(--orca-background);
  border: 1px solid var(--orca-border);
  overflow-x: auto;
}

.gh-hand-cards {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  row-gap: 8px;
  padding-left: 12px;
}

.gh-card-btn {
  position: relative;
  width: 34px;
  height: 52px;
  margin-left: -12px;
  padding: 3px 3px;
  border-radius: 5px;
  border: 1px solid color-mix(in srgb, var(--orca-border) 80%, #555 20%);
  background: var(--gh-card-face);
  color: var(--gh-card-ink);
  font-family: var(--orca-font-mono, ui-monospace, monospace);
  font-weight: 700;
  font-size: 12px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: space-between;
  cursor: pointer;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.16);
  transition: transform 0.1s ease, border-color 0.1s ease;
}

html[data-compact="true"] .gh-card-btn {
  width: 30px;
  height: 42px;
  margin-left: -8px;
  font-size: 11px;
  box-shadow: none;
}

.gh-card-btn.red {
  color: var(--gh-card-red);
}

.gh-card-btn:hover {
  transform: translateY(-4px);
  z-index: 2;
}

.gh-card-btn.selected {
  transform: translateY(-10px);
  border-color: var(--orca-primary);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--orca-primary) 50%, transparent);
  z-index: 3;
}

.gh-card-suit {
  font-size: 10px;
  line-height: 1;
}

.gh-card-joker {
  font-size: 10px;
  line-height: 1.1;
  writing-mode: vertical-rl;
  text-orientation: upright;
}

.gh-settlement {
  padding: 10px;
  border-radius: var(--orca-radius, 6px);
  border: 1px solid var(--orca-primary);
  background: color-mix(in srgb, var(--orca-primary) 8%, var(--orca-card));
  display: flex;
  flex-direction: column;
  gap: 6px;
}

/* ==================== Ephemeral Chat Drawer ==================== */

.gh-chat-box {
  border-top: 1px solid var(--orca-border);
  background: var(--orca-card);
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
}

.gh-chat-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  cursor: pointer;
  background: transparent;
  border: 0;
  color: var(--orca-foreground);
  font: inherit;
  font-size: 11px;
  width: 100%;
  text-align: left;
}

.gh-chat-toggle:hover {
  background: var(--orca-accent);
}

.gh-chat-messages {
  max-height: 120px;
  overflow-y: auto;
  padding: 4px 10px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  border-top: 1px solid var(--orca-border);
  background: var(--orca-background);
}

.gh-chat-line {
  font-size: 11px;
  word-break: break-word;
  user-select: text;
}

.gh-chat-sender {
  font-weight: 600;
  color: var(--orca-primary);
  margin-right: 4px;
}

.gh-chat-form {
  display: flex;
  gap: 6px;
  padding: 6px 10px;
  border-top: 1px solid var(--orca-border);
}

.gh-toast {
  position: fixed;
  bottom: 12px;
  right: 12px;
  padding: 6px 10px;
  border-radius: 5px;
  background: var(--orca-popover, var(--orca-card));
  color: var(--orca-popover-foreground, var(--orca-foreground));
  border: 1px solid var(--orca-border);
  font-size: 11px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);
  z-index: 99;
}
`
