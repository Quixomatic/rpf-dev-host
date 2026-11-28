/**
 * The stage chrome's own stylesheet: plain CSS with shadcn-like tokens (neutral, light and dark), so the chrome
 * looks like the rest of rpf without depending on the portal's Tailwind sheet.
 */
export const STAGE_CSS = `
:root { --bg: #fafafa; --card: #ffffff; --fg: #0a0a0a; --muted: #737373; --border: #e5e5e5; --accent: #f5f5f5;
  --primary: #171717; --primary-fg: #fafafa; --bad: #dc2626; --stage: #f4f4f5; color-scheme: light; }
:root.dark { --bg: #0a0a0a; --card: #171717; --fg: #fafafa; --muted: #a3a3a3; --border: #262626; --accent: #262626;
  --primary: #fafafa; --primary-fg: #171717; --bad: #f87171; --stage: #111113; color-scheme: dark; }
* { box-sizing: border-box; }
html, body, #rpf-stage { height: 100%; margin: 0; }
body { font: 13px/1.45 ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif; background: var(--bg); color: var(--fg); }
.st-root { display: flex; flex-direction: column; height: 100%; }
.st-empty { padding: 48px; color: var(--muted); }
.st-bar { display: flex; align-items: center; gap: 10px; padding: 8px 12px; border-bottom: 1px solid var(--border); background: var(--card); flex-wrap: wrap; }
.st-brand { font-weight: 600; letter-spacing: -0.01em; }
.st-grow { flex: 1; }
.st-body { display: flex; flex: 1; min-height: 0; }
.st-side { width: 340px; flex: none; display: flex; flex-direction: column; border-right: 1px solid var(--border); background: var(--card); min-height: 0; }
.st-tabs { display: flex; gap: 2px; padding: 8px; border-bottom: 1px solid var(--border); }
.st-tabs button, .st-seg button { border: 0; background: transparent; color: var(--muted); padding: 5px 10px; border-radius: 6px; cursor: pointer; font: inherit; text-transform: capitalize; }
.st-tabs button.on, .st-seg button.on { background: var(--accent); color: var(--fg); font-weight: 500; }
.st-seg { display: flex; align-items: center; gap: 2px; padding: 2px; border: 1px solid var(--border); border-radius: 8px; }
.st-panel { padding: 12px; overflow: auto; flex: 1; display: flex; flex-direction: column; gap: 12px; }
.st-field { display: flex; flex-direction: column; gap: 4px; }
.st-label { display: flex; align-items: center; justify-content: space-between; font-weight: 500; }
.st-input { font: inherit; color: var(--fg); background: var(--bg); border: 1px solid var(--border); border-radius: 6px; padding: 6px 8px; min-width: 0; }
.st-input:focus { outline: 2px solid var(--primary); outline-offset: -1px; }
.st-picker { max-width: 360px; }
.st-px { width: 64px; padding: 3px 6px; }
.st-area { resize: vertical; }
.st-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
.st-btn { font: inherit; border: 1px solid var(--border); background: var(--card); color: var(--fg); border-radius: 6px; padding: 5px 10px; cursor: pointer; text-decoration: none; }
.st-btn:hover { background: var(--accent); }
.st-link { font: inherit; border: 0; background: none; color: var(--muted); cursor: pointer; padding: 0; text-decoration: underline; text-underline-offset: 2px; }
.st-link:hover { color: var(--fg); }
.st-row-actions { display: flex; gap: 12px; align-items: center; }
.st-pair { display: flex; gap: 6px; align-items: center; }
.st-pair .st-input { flex: 1; }
.st-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; max-height: 220px; overflow: auto; }
.st-muted { color: var(--muted); font-size: 12px; }
.st-bad { color: var(--bad); font-size: 12px; }
.st-error { margin: 8px 12px 0; padding: 8px; border: 1px solid var(--bad); color: var(--bad); border-radius: 6px; }
.st-swatch { width: 20px; height: 20px; border-radius: 4px; border: 1px solid var(--border); }
.st-foot { padding: 8px 12px; border-top: 1px solid var(--border); color: var(--muted); font-size: 12px; }
.st-stage { flex: 1; min-width: 0; overflow: auto; background: var(--stage); display: flex; justify-content: center; padding: 16px; }
.st-frame-wrap { display: flex; flex-direction: column; height: 100%; max-width: 100%; flex: none; }
.st-size { text-align: center; color: var(--muted); font-size: 11px; padding-bottom: 4px; }
.st-frame { flex: 1; width: 100%; border: 1px solid var(--border); border-radius: 8px; background: var(--card); }
/* Narrow (Forge's preview pane, a phone): the panel stacks above the stage instead of beside it. */
@media (max-width: 900px) {
  .st-body { flex-direction: column; }
  .st-side { width: auto; max-height: 42%; border-right: 0; border-bottom: 1px solid var(--border); }
  .st-stage { padding: 8px; }
  .st-picker { max-width: 100%; flex: 1 1 100%; }
}
`;
