/**
 * The stage chrome's own stylesheet: plain CSS on Forge's tokens (zinc neutrals, the blue-indigo primary, a true
 * black dark mode, 0.5rem control radius; rpf-forge src/client/styles.css), so the stage looks like Forge around it
 * without depending on the portal's Tailwind sheet.
 */
export const STAGE_CSS = `
:root {
  --bg: oklch(99.2% 0 0); --fg: oklch(0.21 0.006 285.885); --card: oklch(1 0 0);
  --muted: oklch(0.967 0.001 286.375); --muted-fg: oklch(0.552 0.016 285.938);
  --accent: oklch(0.967 0.001 286.375); --border: oklch(0.92 0.004 286.32); --input: oklch(0.871 0.006 286.286);
  --primary: oklch(0.488 0.217 264); --primary-fg: oklch(1 0 0); --ring: oklch(0.488 0.217 264 / 0.24);
  --bad: oklch(0.505 0.213 27.518); --ok: oklch(0.508 0.118 165.612); --stage: oklch(0.967 0.001 286.375);
  --input-bg: oklch(1 0 0); --thumb: oklch(1 0 0); --shadow-xs: 0 1px 2px rgb(0 0 0 / 5%);
  --radius: 0.5rem; color-scheme: light;
}
:root.dark {
  --bg: #000; --fg: oklch(0.97 0 0); --card: color-mix(in srgb, oklch(0.145 0 0) 97%, white);
  --muted: rgb(255 255 255 / 4%); --muted-fg: oklch(0.708 0 0); --accent: rgb(255 255 255 / 6%);
  --border: rgb(255 255 255 / 8%); --input: rgb(255 255 255 / 14%);
  --primary: oklch(0.571 0.21 264); --primary-fg: oklch(1 0 0); --ring: oklch(0.571 0.21 264 / 0.36);
  --bad: oklch(0.704 0.191 22.216); --ok: oklch(0.765 0.177 163.223); --stage: #0a0a0a;
  --input-bg: rgb(255 255 255 / 3%); --thumb: oklch(0.97 0 0); --shadow-xs: none; color-scheme: dark;
}
* { box-sizing: border-box; }
html, body, #rpf-stage { height: 100%; margin: 0; }
body { font: 13px/1.45 -apple-system, BlinkMacSystemFont, 'Inter Variable', 'Segoe UI', system-ui, sans-serif;
  background: var(--bg); color: var(--fg); -webkit-font-smoothing: antialiased; }
button, input, select, textarea { font: inherit; color: inherit; }
:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }
.st-root { display: flex; flex-direction: column; height: 100%; }
.st-loading { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  padding: 48px; color: var(--muted-fg); text-align: center; }
.st-loading strong { color: var(--fg); font-weight: 500; }
/* Loading states wait 150 ms before they show (fast loads never flash), then fade in. */
.st-wait { opacity: 0; animation: st-reveal .18s ease-out 150ms forwards; }
@keyframes st-reveal { to { opacity: 1; } }
.st-ring { width: 18px; height: 18px; border-radius: 50%; border: 2px solid var(--border); border-top-color: var(--muted-fg);
  animation: st-spin .9s linear infinite; }
@keyframes st-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .st-wait { animation-duration: 1ms; } .st-ring { animation-duration: 2.5s; } }

/* Top bar */
.st-bar { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--border);
  background: var(--card); flex-wrap: wrap; }
.st-brand { font-weight: 600; letter-spacing: -0.01em; margin-right: 2px; }
.st-grow { flex: 1; }
.st-picker { width: auto; max-width: 340px; }
.st-seg { display: inline-flex; align-items: center; gap: 2px; padding: 2px; border-radius: var(--radius);
  background: var(--muted); border: 1px solid var(--border); }
.st-seg button { height: 24px; border: 0; background: transparent; color: var(--muted-fg); padding: 0 9px;
  border-radius: calc(var(--radius) - 2px); cursor: pointer; text-transform: capitalize; font-size: 12px; }
.st-seg button:hover { color: var(--fg); }
.st-seg button.on { background: var(--card); color: var(--fg); font-weight: 500; box-shadow: 0 1px 2px rgb(0 0 0 / 8%); }
:root.dark .st-seg button.on { background: rgb(255 255 255 / 10%); box-shadow: none; }
.st-px { width: 54px; height: 24px; border: 0; background: transparent; padding: 0 6px; font-size: 12px;
  font-variant-numeric: tabular-nums; border-radius: calc(var(--radius) - 2px); }
.st-px:focus { background: var(--card); outline: none; box-shadow: inset 0 0 0 1px var(--primary); }

/* Buttons */
.st-btn { display: inline-flex; align-items: center; justify-content: center; gap: 4px; height: 30px; padding: 0 10px;
  border: 1px solid var(--input); background: var(--input-bg); color: var(--fg); border-radius: var(--radius);
  cursor: pointer; text-decoration: none; font-weight: 500; white-space: nowrap; box-shadow: var(--shadow-xs); }
.st-btn:hover { background: var(--accent); }
.st-btn:disabled { opacity: .5; cursor: default; background: var(--input-bg); }
.st-btn-sm { height: 26px; padding: 0 8px; font-size: 12px; border-radius: calc(var(--radius) - 2px); }
.st-btn-ghost { border-color: transparent; background: transparent; box-shadow: none; color: var(--muted-fg); }
.st-btn-ghost:hover { color: var(--fg); background: var(--accent); }
.st-btn-ghost:disabled { background: transparent; }
.st-btn-primary { border-color: var(--primary); background: var(--primary); color: var(--primary-fg); }
.st-btn-primary:hover { background: color-mix(in srgb, var(--primary) 90%, black); }
.st-icon-btn { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px;
  border: 0; border-radius: var(--radius); background: transparent; color: var(--muted-fg); cursor: pointer;
  font-size: 16px; line-height: 1; }
.st-icon-btn:hover { background: var(--accent); color: var(--fg); }

/* Layout */
.st-body { display: flex; flex: 1; min-height: 0; }
.st-side { width: 340px; flex: none; display: flex; flex-direction: column; border-right: 1px solid var(--border);
  background: var(--card); min-height: 0; }
.st-tabs { display: flex; gap: 2px; margin: 10px 12px 0; padding: 2px; border-radius: var(--radius);
  background: var(--muted); border: 1px solid var(--border); }
.st-tabs button { flex: 1; min-width: 0; height: 26px; border: 0; background: transparent; color: var(--muted-fg);
  border-radius: calc(var(--radius) - 2px); cursor: pointer; text-transform: capitalize; font-size: 12px;
  font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.st-tabs button:hover { color: var(--fg); }
.st-tabs button.on { background: var(--card); color: var(--fg); box-shadow: 0 1px 2px rgb(0 0 0 / 8%); }
:root.dark .st-tabs button.on { background: rgb(255 255 255 / 10%); box-shadow: none; }
.st-scroll { flex: 1; min-height: 0; overflow: auto; }
.st-panel { padding: 14px 12px 20px; display: flex; flex-direction: column; gap: 14px; }

/* Section headers */
.st-section-head { display: flex; align-items: flex-start; gap: 8px; }
.st-section-text { flex: 1; min-width: 0; }
.st-section-title { margin: 0; font-size: 13px; font-weight: 600; line-height: 26px; }
.st-section-actions { display: flex; gap: 2px; flex: none; }

/* Fields */
.st-fields { display: flex; flex-direction: column; }
.st-field { display: flex; flex-direction: column; gap: 6px; padding: 12px 0; border-top: 1px solid var(--border);
  min-width: 0; }
.st-field:first-child { border-top: 0; padding-top: 2px; }
.st-field-inline { flex-direction: row; align-items: flex-start; gap: 12px; }
.st-field-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.st-field-control { flex: none; display: flex; align-items: center; min-height: 20px; }
.st-label-row { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.st-label { flex: 1; min-width: 0; font-weight: 500; font-size: 13px; line-height: 20px; overflow-wrap: anywhere; cursor: default; }
.st-field-inline .st-label { cursor: pointer; }
.st-desc { margin: 0; color: var(--muted-fg); font-size: 12px; line-height: 1.45; overflow-wrap: anywhere; }
.st-bad { margin: 0; color: var(--bad); font-size: 12px; overflow-wrap: anywhere; }
.st-reset { flex: none; border: 0; background: none; padding: 0 2px; color: var(--primary); font-size: 12px; cursor: pointer;
  border-radius: 4px; }
.st-reset:hover { text-decoration: underline; text-underline-offset: 2px; }
.st-empty-note { margin: 0; padding: 16px; border: 1px dashed var(--border); border-radius: var(--radius);
  color: var(--muted-fg); text-align: center; }

/* Inputs */
.st-input { display: block; width: 100%; min-width: 0; height: 32px; padding: 0 10px; border: 1px solid var(--input);
  border-radius: var(--radius); background: var(--input-bg); color: var(--fg); box-shadow: var(--shadow-xs);
  transition: box-shadow .15s, border-color .15s; }
.st-input::placeholder { color: color-mix(in srgb, var(--muted-fg) 72%, transparent); }
.st-input:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 3px var(--ring); }
.st-select { padding-right: 6px; cursor: pointer; }
.st-select option { background: var(--card); color: var(--fg); }
.st-num { font-variant-numeric: tabular-nums; }
.st-area { height: auto; min-height: 56px; padding: 7px 10px; resize: vertical; line-height: 1.45; }
.st-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
.st-json { min-height: 280px; }
.st-pair { display: flex; gap: 6px; align-items: center; min-width: 0; }
.st-pair .st-input { flex: 1; }
.st-swatch { flex: none; width: 32px; height: 32px; border-radius: var(--radius); border: 1px solid var(--input); }
.st-picker-box { display: flex; flex-direction: column; gap: 6px; }
.st-list { list-style: none; margin: 0; padding: 4px; display: flex; flex-direction: column; gap: 1px; max-height: 220px;
  overflow: auto; border: 1px solid var(--border); border-radius: var(--radius); }
.st-list-item { display: block; width: 100%; text-align: left; border: 0; background: none; padding: 5px 8px;
  border-radius: calc(var(--radius) - 2px); cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.st-list-item:hover { background: var(--accent); }

/* Switch (Forge's: a pill track, primary when on, the thumb slides) */
.st-switch { position: relative; display: inline-flex; align-items: center; flex: none; width: 30px; height: 18px;
  padding: 2px; border: 0; border-radius: 999px; background: var(--input); cursor: pointer;
  transition: background-color .2s; }
.st-switch[aria-checked='true'] { background: var(--primary); }
.st-switch:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
.st-switch-thumb { display: block; width: 14px; height: 14px; border-radius: 999px; background: var(--thumb);
  box-shadow: 0 1px 2px rgb(0 0 0 / 15%); transition: transform .15s; }
.st-switch[aria-checked='true'] .st-switch-thumb { transform: translateX(12px); background: #fff; }
:root.dark .st-switch[aria-checked='false'] .st-switch-thumb { background: var(--muted-fg); }

/* Server facts */
.st-kv { margin: 0; display: flex; flex-direction: column; }
.st-kv-row { display: grid; grid-template-columns: 96px 1fr; gap: 10px; padding: 8px 0; border-top: 1px solid var(--border); }
.st-kv-row:first-child { border-top: 0; padding-top: 0; }
.st-kv dt { color: var(--muted-fg); font-size: 12px; line-height: 20px; }
.st-kv dd { margin: 0; min-width: 0; overflow-wrap: anywhere; line-height: 20px; }
.st-kv code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
.st-status { display: inline-flex; align-items: center; gap: 6px; }
.st-status::before { content: ''; width: 6px; height: 6px; border-radius: 999px; background: currentColor; flex: none; }
.st-status-ok { color: var(--ok); }
.st-status-bad { color: var(--bad); }

.st-error { margin: 10px 12px 0; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--bad) 40%, transparent);
  background: color-mix(in srgb, var(--bad) 8%, transparent); color: var(--bad); border-radius: var(--radius); font-size: 12px; }

/* Stage */
.st-stage { flex: 1; min-width: 0; overflow: auto; background: var(--stage); display: flex; justify-content: center; padding: 16px; }
.st-frame-wrap { display: flex; flex-direction: column; height: 100%; max-width: 100%; flex: none; }
.st-size { text-align: center; color: var(--muted-fg); font-size: 11px; padding-bottom: 4px; font-variant-numeric: tabular-nums; }
.st-frame-box { position: relative; flex: 1; display: flex; min-height: 0; }
.st-frame { flex: 1; width: 100%; border: 1px solid var(--border); border-radius: var(--radius); background: var(--card); }
.st-frame-loading { position: absolute; inset: 1px; display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 10px; border-radius: var(--radius); background: var(--card); color: var(--muted-fg); font-size: 12px; }

/* While Forge's "Point at it" runs in the frame, the chrome steps back: only the component can be picked. */
.st-pointing .st-bar, .st-pointing .st-side { opacity: .45; transition: opacity .15s; }
.st-pointing .st-frame { border-color: var(--primary); box-shadow: 0 0 0 3px var(--ring); }

/* Narrow (Forge's preview pane, a phone): the panel stacks above the stage instead of beside it. */
@media (max-width: 900px) {
  .st-body { flex-direction: column; }
  .st-side { width: auto; max-height: 46%; border-right: 0; border-bottom: 1px solid var(--border); }
  .st-stage { padding: 8px; }
  .st-picker { max-width: none; flex: 1 1 220px; }
}
`;
