const dark = `--bg: #1c1c1c; --fg: #eee; --muted: #aaa; --line: #3a3a3a; --soft: #2a2a2a; --ink-good: #7ccb5a; --ink-mid: #f2a23a; --ink-poor: #ff7b7b; --ink-none: #bbb; --ink-info: #8ab8ff; --ink-seo: #c4a8ff; color-scheme: dark;`

export const css = `
:host { all: initial; }
* { box-sizing: border-box; font: inherit; color: inherit; }
div, section, article, fieldset { font: 13px/1.5 system-ui, sans-serif; color: var(--fg); direction: ltr; text-align: left; }
:host { --bg: #fff; --fg: #191919; --muted: #666; --line: #ddd; --soft: #f3f3f3; --ink-good: #2f7016; --ink-mid: #8f5000; --ink-poor: #b32424; --ink-none: #555; --ink-info: #1d4fb8; --ink-seo: #6a35b5; color-scheme: light; }
:host([theme="dark"]) { ${dark} }
@media (prefers-color-scheme: dark) { :host([theme="auto"]) { ${dark} } }
[hidden] { display: none !important; }
.good { --tone: #3f8f1f; --ink: var(--ink-good); } .needs-improvement { --tone: #e8890c; --ink: var(--ink-mid); } .poor { --tone: #d93434; --ink: var(--ink-poor); } .none { --tone: #888; --ink: var(--ink-none); } .info { --tone: #3b82f6; --ink: var(--ink-info); } .seo { --tone: #8b5cf6; --ink: var(--ink-seo); }
strong, h3 { font-weight: 600; }
button { cursor: pointer; background: var(--bg); border: 1px solid var(--line); border-radius: 8px; padding: 4px 10px; }
button:focus-visible { outline: 2px solid #3b82f6; outline-offset: 2px; }
.launcher { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; border: 3px solid var(--tone); border-radius: 999px; padding: 8px 14px; }
.panel { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; display: flex; width: 420px; max-height: 78vh; overflow: hidden; background: var(--bg); border: 1px solid var(--line); border-radius: 16px; box-shadow: 0 8px 32px #0003; }
.main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.body { flex: 1; min-height: 0; overflow: auto; padding: 4px 16px 16px; }
header { display: flex; gap: 2px; align-items: center; padding: 10px 8px 6px 16px; }
.page-title { font-size: 16px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; outline: none; }
.icon { fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; flex: none; }
.icon-button { display: inline-flex; padding: 7px; color: var(--muted); } .icon-button:hover, .nav-item:hover { background: var(--soft); color: var(--fg); }
.back { margin-left: -8px; } .with-icon { display: flex; align-items: center; gap: 4px; margin-left: -8px; }
.rail { display: flex; flex-direction: column; gap: 4px; padding: 10px 7px; border-right: 1px solid var(--line); overflow: auto; }
.nav-item { border: 0; color: var(--muted); } .rail .nav-item { display: flex; padding: 9px; border-radius: 10px; } .rail .nav-item[aria-pressed="true"] { background: var(--soft); color: var(--fg); }
.tabs { display: flex; gap: 16px; padding: 0 16px; border-bottom: 1px solid var(--line); overflow-x: auto; scrollbar-width: none; flex: none; }
.tabs .nav-item { flex: none; padding: 8px 0; border-radius: 0; border-bottom: 2px solid transparent; } .tabs .nav-item:hover { background: none; } .tabs .nav-item[aria-pressed="true"] { color: var(--fg); font-weight: 600; border-color: var(--fg); }
.nav-tabs .body { padding-top: 12px; }
.lines { margin: 0 -16px; } .line { display: flex; align-items: center; gap: 12px; width: 100%; border: 0; border-top: 1px solid var(--line); border-radius: 0; padding: 11px 16px; text-align: left; } .lines .line:first-child { border-top: 0; }
.line:hover { background: var(--soft); } .line > .icon { color: var(--muted); } .line > .icon:last-child { width: 14px; height: 14px; } .line button:focus-visible, .line:focus-visible { outline-offset: -2px; }
.rings { display: flex; justify-content: space-between; margin: 0 -6px 12px; } .rings button { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 6px; font-size: 12px; } .rings button:hover { background: var(--soft); }
.first { display: flex; flex-direction: column; gap: 2px; width: 100%; text-align: left; padding: 12px 14px; margin-bottom: 12px; border-radius: 12px; border: 1px solid var(--tone); } .first strong { font-size: 15px; } .first:hover { background: var(--soft); }
.issue-view .title, .tour .title { font-size: 16px; font-weight: 600; margin-top: 14px; }
.number { font-size: 38px; font-weight: 600; line-height: 1.15; color: var(--ink); }
.gauge { display: flex; gap: 2px; position: relative; margin: 12px 0 8px; } .gauge i { height: 6px; border-radius: 3px; background: var(--tone); flex-basis: 0; } .gauge .pin { position: absolute; top: -4px; width: 4px; height: 14px; margin-left: -2px; background: var(--fg); box-shadow: 0 0 0 2px var(--bg); }
.diff { font: 12px/1.6 ui-monospace, monospace; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; margin: 10px 0; } .diff div { font: inherit; padding: 5px 10px; overflow-wrap: anywhere; white-space: pre-wrap; } .diff .del { color: var(--ink-poor); background: #d9343418; } .diff .add { color: var(--ink-good); background: #3f8f1f1f; }
.segments { display: flex; background: var(--soft); border-radius: 10px; padding: 3px; } .segments label { flex: 1; text-align: center; padding: 7px; border-radius: 8px; cursor: pointer; } .segments label:has(:checked) { background: var(--bg); font-weight: 600; box-shadow: 0 1px 3px #0003; }
.segments button { flex: 1; border: 0; background: none; padding: 7px 4px; white-space: nowrap; } .segments button[aria-pressed="true"] { background: var(--bg); font-weight: 600; box-shadow: 0 1px 3px #0003; } .segments + * { margin-top: 12px; }
.preview { border: 1px solid var(--line); border-radius: 12px; padding: 10px 14px; margin: 6px 0; overflow: hidden; } .preview strong { display: block; font-size: 16px; line-height: 1.3; overflow-wrap: anywhere; } .preview p { margin: 2px 0; font-size: 12px; } .preview .link { color: var(--ink-info); font-weight: 400; font-size: 18px; }
.cover { display: flex; align-items: center; justify-content: center; margin: -10px -14px 10px; padding: 14px; min-height: 64px; background: var(--soft); color: var(--muted); font-size: 12px; text-align: center; overflow-wrap: anywhere; } canvas.cover { display: block; width: calc(100% + 28px); padding: 0; }
.item { padding: 8px 0; border-top: 1px solid var(--line); } .item p { margin: 0; font-size: 12px; } .item-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 6px; } .item-head strong { flex: 1 1 140px; min-width: 0; overflow-wrap: anywhere; }
.heading { display: flex; align-items: baseline; gap: 8px; width: 100%; border: 0; border-radius: 6px; padding: 5px 4px; text-align: left; } button.heading:hover { background: var(--soft); } .heading .grow { overflow-wrap: anywhere; }
.pictures { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; } .pictures label { text-align: center; cursor: pointer; }
.picture { display: block; position: relative; height: 64px; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; margin-bottom: 6px; } .picture i { position: absolute; background: #9996; border-radius: 3px; }
.pictures label:has(:checked) .picture { border-color: #3b82f6; box-shadow: 0 0 0 1px #3b82f6; } .pictures label:has(:checked) .choice { font-weight: 600; } .pictures :checked + .picture i { background: #3b82f699; }
fieldset input { position: absolute; opacity: 0; pointer-events: none; } fieldset label { position: relative; } fieldset label:has(:focus-visible) { outline: 2px solid #3b82f6; outline-offset: 2px; border-radius: 8px; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 14px; }
.note { border-left: 3px solid #e8890c; padding-left: 8px; }
table { width: 100%; border-collapse: collapse; } td, th { text-align: left; padding: 4px 6px 4px 0; border-top: 1px solid var(--line); vertical-align: top; overflow-wrap: break-word; } th { font-weight: 600; }
td.num, th.num { text-align: right; white-space: nowrap; }
select, input[type="search"] { background: var(--soft); border: 1px solid var(--line); border-radius: 8px; padding: 5px 8px; width: 100%; margin-bottom: 6px; }
.big { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
:host([report]) .panel { position: static; width: auto; max-width: 860px; max-height: none; margin: 24px auto; box-shadow: none; }
.check { display: flex; align-items: baseline; gap: 8px; padding: 6px 0; border-top: 1px solid var(--line); } .check .grow { overflow-wrap: anywhere; } .when { flex: none; width: 62px; text-align: right; }
.fix-row { display: flex; align-items: flex-start; gap: 12px; } .fix-row .chip { margin-left: 0; }
.chips button[aria-pressed="true"] { background: var(--fg); color: var(--bg); }
.k-file { --kind: #3b82f6; } .k-api { --kind: #0d9488; } .k-long-task { --kind: #e8890c; } .k-interaction { --kind: #8b5cf6; } .k-shift { --kind: #db2777; } .k-error { --kind: #d93434; }
.stages { display: flex; gap: 3px; margin-top: 6px; } .stages i { height: 10px; min-width: 4px; flex-basis: 0; border-radius: 5px; background: var(--tone); }
.title { font-size: 16px; font-weight: 600; margin: 10px 0; }
.filter { display: inline-flex; align-items: center; gap: 6px; border-radius: 999px; font-size: 12px; } .dot-kind { width: 8px; height: 8px; border-radius: 50%; background: var(--kind); }
.stage { margin-top: 14px; padding-left: 12px; border-left: 3px solid var(--tone); } .stage-head { display: flex; align-items: center; gap: 8px; } .stage-head strong { font-size: 14px; } .range { font-size: 12px; white-space: nowrap; }
.event { padding: 9px 0 3px; } .event-text { display: flex; align-items: center; gap: 8px; } .event-name { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; } .time { font-weight: 600; white-space: nowrap; }
.lane2 { position: relative; height: 8px; margin: 5px 0 3px; border-radius: 4px; background: var(--soft); overflow: hidden; } .lane2 i { position: absolute; top: 0; height: 8px; min-width: 4px; border-radius: 4px; background: var(--kind); } .lane2 .point { width: 8px !important; }
.solve { display: flex; align-items: center; gap: 8px; width: 100%; margin: 5px 0; text-align: left; border-color: transparent; color: var(--ink); background: color-mix(in srgb, var(--tone) 10%, transparent); font-weight: 600; } .solve:hover { background: color-mix(in srgb, var(--tone) 18%, transparent); } .solve .icon { width: 14px; height: 14px; }
.event-note { font-size: 12px; }
.track { stroke: var(--line); } .arc { stroke: var(--tone); }
svg text { font-size: 11px; font-weight: 600; fill: var(--fg); }
.status { color: var(--ink); }
.muted { color: var(--muted); }
p { margin: 6px 0; overflow-wrap: anywhere; } h3 { margin: 14px 0 4px; }
pre { background: var(--soft); border-radius: 8px; padding: 8px; white-space: pre-wrap; overflow-wrap: anywhere; font: 12px/1.4 ui-monospace, monospace; }
article { border-top: 1px solid var(--line); padding: 8px 0; }
.chip { display: inline-block; border-radius: 999px; padding: 1px 9px; font-size: 12px; font-weight: 600; white-space: nowrap; color: var(--ink); background: color-mix(in srgb, var(--tone) 16%, transparent); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 2px 0 8px; } article .chip { margin-left: 8px; } .tabs .chip { margin-left: 6px; padding: 0 7px; }
.row { display: grid; grid-template-columns: 120px minmax(0, 1fr) 80px; gap: 8px; align-items: center; }
.row span:first-child { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: var(--muted); }
.row span:last-child { text-align: right; }
.lane { height: 8px; overflow: hidden; } .lane i { display: block; height: 8px; min-width: 2px; border-radius: 4px; background: #999; } .lane i.hot { background: #d93434; }
.grow { flex: 1; min-width: 0; }
.plain { border-color: transparent; padding: 4px 8px; }
.primary { background: var(--fg); color: var(--bg); border-color: var(--fg); }
.dot, .marker { display: inline-flex; align-items: center; justify-content: center; flex: none; min-width: 24px; height: 24px; padding: 0 5px; border-radius: 999px; font-size: 12px; font-weight: 600; }
.dot { background: var(--soft); color: var(--ink); border: 1px solid var(--tone); }
.launcher { display: flex; align-items: center; gap: 6px; }
.ring { display: flex; } .ring svg text { font-size: 12px; }
.drawer { top: 0; right: 0; bottom: 0; width: 440px; max-height: none; border-radius: 0; border-width: 0 0 0 1px; }
.tour { position: fixed; left: 0; top: 0; z-index: 2147483647; width: 340px; max-width: 100vw; max-height: calc(100vh - 24px); overflow: auto; background: var(--bg); border: 1px solid var(--line); border-top: 3px solid var(--tone); border-radius: 12px; padding: 0 16px 14px; box-shadow: 0 8px 32px #0003; } .tour header { padding: 10px 0 0; margin-right: -8px; gap: 6px; } .tour .number { font-size: 32px; }
.fix { background: var(--soft); border-radius: 8px; padding: 8px; }
  .main > .status-line { margin: 0; padding: 8px 16px; border-top: 1px solid var(--line); } .status-line:empty { display: none; }
.marker { position: fixed; left: 0; top: 0; z-index: 2147483645; background: var(--tone); color: #000; border: 2px solid #fff; box-shadow: 0 1px 4px #0006; } .marker.poor { color: #fff; background: #c62828; }
.frame { position: fixed; left: 0; top: 0; z-index: 2147483644; pointer-events: none; outline: 3px dashed var(--tone); outline-offset: 1px; border-radius: 4px; }
.note-card { position: fixed; left: 0; top: 0; z-index: 2147483645; pointer-events: none; max-width: 280px; background: var(--bg); border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; box-shadow: 0 4px 16px #0003; }
.note-card p { margin: 2px 0 0; }
.lab { margin-top: 8px; border-top: 1px solid var(--line); } .lab fieldset { margin: 10px 0; } .lab a { color: var(--ink-info); } .lab pre { margin: 6px 0; } .lab .link { padding: 0; border: 0; background: none; color: var(--ink-info); font: inherit; text-decoration: underline; cursor: pointer; } .lab-head { display: flex; align-items: center; gap: 8px; margin-top: 12px; } .lab-head h3 { margin: 0; font-size: 14px; } .lab-head button { padding: 7px 14px; } fieldset:disabled, .lab [type="search"]:disabled { opacity: .6; }
fieldset { border: 0; padding: 0; margin: 16px 0; } legend { font-weight: 600; padding: 0; margin-bottom: 4px; }
.hint { display: block; }
@media (max-width: 520px) {
  .panel { left: 0; right: 0; bottom: 0; width: auto; max-height: 80vh; border-radius: 16px 16px 0 0; }
  .drawer { left: 0; top: auto; width: auto; max-height: 80vh; border-width: 1px 0 0; border-radius: 12px 12px 0 0; }
  .tour { width: 100vw; max-height: 55vh; border-radius: 12px 12px 0 0; }
  .launcher[aria-expanded="true"] { display: none; }
}
`
