import { CREW_CALLER, FIRST_MATE_CALLER, PERSON_CALLER } from "@core/toolActivity/toolActivity";
import { FACT_GAP } from "@shared/factGap";
import * as m from "@shared/i18n/messages.generated";

/**
 * The live page of the tool-call feed (docs/tool-activity.md): one
 * self-contained file, its style and script inline, so a sidecar display can
 * show it whole in a frame or through a web view that copies the page and
 * answers only its own same-origin reads. It draws the newest call large -
 * what ran and what came back - and the recent calls below, the one drawn
 * large marked, any of which a press draws large instead; it follows the
 * feed through `/live/events`, or by reading `/live/recent` every two seconds
 * where a page has no EventSource. Its reads name root paths, which a web
 * view that runs the copied page answers against the page's own address. A
 * call another computer sent names that computer beside its caller.
 */

/** How often a page with no event stream reads the feed, in milliseconds. */
export const LIVE_POLL_MS = 2_000;
/** How many recent calls the page lists under the one it shows large. */
export const LIVE_LISTED = 40;

const PAGE_STYLE = `
  html, body { height: 100%; background: var(--bg-0); color: var(--fg-1); }
  body { font-family: var(--font-text); font-size: var(--text-base); line-height: var(--leading-body); }
  .ta { display: flex; flex-direction: column; gap: var(--space-4); padding: var(--space-5); min-height: 100%; }
  .ta-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-3); }
  .ta-head h1 { margin: 0; font-size: var(--text-lg); font-weight: var(--weight-medium); }
  .ta-state { font-size: var(--text-sm); color: var(--fg-3); }
  .ta-state[data-state="live"] { color: var(--accent); }
  .ta-state[data-state="offline"] { color: var(--warn); }
  .ta-empty { color: var(--fg-2); margin: 0; }
  .ta-now { background: var(--bg-2); border: 1px solid var(--line-1); border-radius: var(--radius-l); padding: var(--space-5); display: flex; flex-direction: column; gap: var(--space-3); }
  .ta-now[data-outcome="error"] { border-color: var(--danger); }
  .ta-line { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-2) var(--space-3); }
  .ta-name { font-family: var(--font-mono); font-size: var(--text-xl); color: var(--accent); overflow-wrap: anywhere; }
  .ta-chip { font-size: var(--text-sm); border: 1px solid var(--line-2); border-radius: var(--radius-pill); padding: 0 var(--space-2); color: var(--fg-2); }
  .ta-chip[data-outcome="ok"] { color: var(--ok); border-color: var(--ok); }
  .ta-chip[data-outcome="error"] { color: var(--danger); border-color: var(--danger); }
  .ta-meta { font-size: var(--text-sm); color: var(--fg-3); }
  .ta-label { font-size: var(--text-xs); letter-spacing: var(--tracking-label); text-transform: uppercase; color: var(--fg-3); margin: 0; }
  .ta-block { margin: 0; font-family: var(--font-mono); font-size: var(--text-sm); white-space: pre-wrap; overflow-wrap: anywhere; background: var(--bg-1); border: 1px solid var(--line-1); border-radius: var(--radius-m); padding: var(--space-3); max-height: 40vh; overflow: auto; }
  .ta-cut { font-size: var(--text-xs); color: var(--fg-3); }
  .ta-earlier h2 { margin: 0 0 var(--space-2); font-size: var(--text-sm); font-weight: var(--weight-medium); color: var(--fg-2); }
  .ta-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--space-1); }
  .ta-row { width: 100%; display: grid; grid-template-columns: auto auto 1fr auto; gap: var(--space-3); align-items: baseline; text-align: start; background: var(--bg-1); color: var(--fg-1); border: 1px solid var(--line-1); border-radius: var(--radius-s); padding: var(--space-2) var(--space-3); font: inherit; font-size: var(--text-sm); cursor: pointer; }
  .ta-row:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .ta-row[aria-current="true"] { border-color: var(--accent); }
  .ta-row-tool { font-family: var(--font-mono); color: var(--fg-1); }
  .ta-row-said { color: var(--fg-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ta-row[data-outcome="error"] .ta-row-tool { color: var(--danger); }
`;

/** The page's script: plain browser JavaScript, given its words and limits as data. */
const PAGE_SCRIPT = `
(() => {
  const W = SETUP.words;
  const GAP = SETUP.gap;
  const theme = new URLSearchParams(location.search).get("theme");
  if (theme === "light" || (theme !== "dark" && matchMedia("(prefers-color-scheme: light)").matches))
    document.documentElement.dataset.theme = "light";
  const events = [];
  let newest = 0;
  let chosen = 0;
  const state = document.querySelector(".ta-state");
  const now = document.querySelector(".ta-now");
  const empty = document.querySelector(".ta-empty");
  const list = document.querySelector(".ta-list");
  const earlier = document.querySelector(".ta-earlier");
  const put = (el, text) => { el.textContent = text; return el; };
  const make = (tag, cls, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (text !== undefined) el.textContent = text; return el; };
  const clock = (at) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
  const took = (ms) => ms < 1000 ? ms + " ms" : (ms / 1000).toFixed(1) + " s";
  const pretty = (text) => { try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; } };
  const who = (caller) => Object.hasOwn(SETUP.callers, caller) ? SETUP.callers[caller] : caller;
  const firstLine = (text) => (text || "").split("\\n").find((line) => line.trim() !== "") || "";
  function setState(name) { state.dataset.state = name; put(state, W[name]); }
  function block(label, text, omitted) {
    const part = make("div");
    part.append(make("p", "ta-label", label), make("pre", "ta-block", text));
    if (omitted > 0) part.append(make("p", "ta-cut", omitted + " " + W.cut));
    return part;
  }
  function drawNow(event) {
    now.hidden = false;
    now.dataset.outcome = event.outcome;
    now.replaceChildren();
    const line = make("div", "ta-line");
    const chip = make("span", "ta-chip", event.outcome === "ok" ? W.ok : W.error);
    chip.dataset.outcome = event.outcome;
    line.append(make("span", "ta-name", event.tool), make("span", "ta-chip", who(event.caller)));
    if (event.computer) line.append(make("span", "ta-chip", event.computer));
    line.append(chip);
    const meta = make("div", "ta-meta", clock(event.at) + GAP + took(event.durationMs) + (event.pictures > 0 ? GAP + event.pictures + " " + W.pictures : ""));
    const ran = event.ran + (event.args ? "\\n" + pretty(event.args) : "");
    now.append(line, meta, block(W.ran, ran, event.argsOmitted), block(W.returned, event.returned ? pretty(event.returned) : W.nothing, event.returnedOmitted));
  }
  function drawList(current) {
    list.replaceChildren();
    const shown = events.slice(-SETUP.listed).reverse();
    earlier.hidden = shown.length < 2;
    for (const event of shown) {
      const item = make("li");
      const row = make("button", "ta-row");
      row.type = "button";
      row.dataset.outcome = event.outcome;
      row.setAttribute("aria-current", String(event.seq === current));
      row.append(make("span", "ta-meta", clock(event.at)), make("span", "ta-row-tool", event.tool), make("span", "ta-row-said", who(event.caller) + (event.computer ? GAP + event.computer : "") + GAP + firstLine(event.returned)), make("span", "ta-meta", took(event.durationMs)));
      row.addEventListener("click", () => { chosen = event.seq; draw(); });
      item.append(row);
      list.append(item);
    }
  }
  function draw() {
    empty.hidden = events.length > 0;
    const shown = events.find((event) => event.seq === chosen) || events[events.length - 1];
    if (shown) drawNow(shown); else now.hidden = true;
    drawList(shown ? shown.seq : 0);
  }
  function restartFrom(feedNewest) {
    if (feedNewest >= newest) return;
    events.length = 0;
    newest = 0;
    chosen = 0;
    draw();
  }
  function take(fresh) {
    let changed = false;
    for (const event of fresh) {
      if (event.seq <= newest) continue;
      newest = event.seq;
      events.push(event);
      changed = true;
    }
    if (events.length > SETUP.kept) events.splice(0, events.length - SETUP.kept);
    if (changed) { chosen = 0; draw(); }
  }
  async function poll() {
    try {
      const answer = await fetch("/live/recent?limit=" + SETUP.kept + "&since=" + newest);
      if (!answer.ok) throw new Error(String(answer.status));
      const read = await answer.json();
      restartFrom(read.newest);
      take(read.events);
      setState("polling");
    } catch { setState("offline"); }
    setTimeout(poll, SETUP.pollMs);
  }
  function stream() {
    const source = new EventSource("/live/events");
    source.addEventListener("open", () => setState("live"));
    source.addEventListener("hello", (message) => { try { restartFrom(JSON.parse(message.data).newest); } catch {} });
    source.addEventListener("call", (message) => { try { take([JSON.parse(message.data)]); } catch {} });
    source.addEventListener("error", () => { if (source.readyState === 2) { source.close(); poll(); } else setState("offline"); });
  }
  setState("connecting");
  draw();
  if (typeof EventSource === "function") stream(); else poll();
})();
`;

/** Words as HTML text, so a catalog word never reads as markup. */
function text(words: string): string {
  return words.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** JSON a script element can hold whole: no `</script>` can end it early. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

/** The whole page, given the app's own style (`clientCopyStyle`) and the feed's limits. */
export function livePage(style: string, limits: { kept: number }): string {
  const setup = {
    kept: limits.kept,
    listed: LIVE_LISTED,
    pollMs: LIVE_POLL_MS,
    gap: FACT_GAP,
    words: {
      connecting: m.settingsToolActivityPageConnecting(),
      live: m.settingsToolActivityPageLive(),
      polling: m.settingsToolActivityPagePolling(),
      offline: m.settingsToolActivityPageOffline(),
      ran: m.settingsToolActivityPageRan(),
      returned: m.settingsToolActivityPageReturned(),
      nothing: m.settingsToolActivityPageNothing(),
      ok: m.settingsToolActivityPageOk(),
      error: m.settingsToolActivityPageError(),
      cut: m.settingsToolActivityPageCut(),
      pictures: m.settingsToolActivityPagePictures(),
    },
    callers: {
      [FIRST_MATE_CALLER]: m.settingsToolActivityPageFirstMate(),
      [PERSON_CALLER]: m.settingsToolActivityPageYou(),
      [CREW_CALLER]: m.settingsToolActivityPageCrew(),
    },
  };
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${text(m.settingsToolActivityPageTitle())}</title>`,
    `<style>${style}\n${PAGE_STYLE}</style>`,
    "</head>",
    "<body>",
    '<main class="ta">',
    `<header class="ta-head"><h1>${text(m.settingsToolActivityPageTitle())}</h1><span class="ta-state" role="status"></span></header>`,
    `<p class="ta-empty">${text(m.settingsToolActivityPageWaiting())}</p>`,
    '<section class="ta-now" aria-live="polite" hidden></section>',
    `<section class="ta-earlier" hidden><h2>${text(m.settingsToolActivityPageRecent())}</h2><ol class="ta-list"></ol></section>`,
    "</main>",
    `<script>const SETUP = ${scriptJson(setup)};${PAGE_SCRIPT}</script>`,
    "</body>",
    "</html>",
  ].join("\n");
}
