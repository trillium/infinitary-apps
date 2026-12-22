import { createHash } from "node:crypto";
import { cardBodyMarkup } from "@shared/cardBodyMarkup";
import { SPELLINGS } from "@shared/codeNames";
import { currentLanguage } from "@shared/i18n/current";
import { formatDate } from "@shared/i18n/format";
import { textDirection } from "@shared/i18n/languages";
import * as m from "@shared/i18n/messages.generated";
import type { ClientCopy, ClientState, ClientTask } from "./projection";

/**
 * A client copy's page (docs/client-copy.md): one self-contained HTML file in
 * the app's look. The page runs one script of its own, fixed text pinned by
 * its hash, that sizes each card's frame. Each card body sits in a sandboxed
 * frame that runs nothing and may fetch nothing, so the body the crew wrote
 * draws as it did in the app and can do no more than draw: its pictures and
 * proof logs, which a click opens in the app, are drawn for a page where no
 * click opens anything (`PAGE_FRAME_STYLE`, `withLogLinesAsWords`).
 */

export const escapeText = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const escapeAttribute = (text: string): string => escapeText(text).replace(/"/g, "&quot;");

/**
 * Fixed text, so the page's policy can name its hash and nothing else may run.
 * A frame is as tall as its body, measured as the app's frame bridge measures
 * it, and is measured again whenever the body's drawing changes size, such as
 * a fold opening on a picture, since the body itself runs nothing to say so.
 * The body is watched from the page: a frame's document may load before this
 * script runs, and its load event then never reaches the listener.
 *
 * A watched frame stops scrolling. Where a browser draws scrollbars that take
 * room, the first fit can find a scrollbar on the still-short frame and measure
 * the body narrower than it draws once the scrollbar goes; the frame then keeps
 * an empty scrollbar and every picture draws that much narrower.
 */
// i18n-exempt: page script, read by a browser
export const SIZE_SCRIPT = `for (const frame of document.querySelectorAll("iframe.card-body")) {
  let watched = null;
  const fit = () => {
    const doc = frame.contentDocument;
    if (!doc?.body) return;
    frame.style.height = Math.ceil(doc.body.getBoundingClientRect().height) + "px";
    if (watched === doc) return;
    watched = doc;
    doc.documentElement.style.overflow = "hidden";
    new ResizeObserver(fit).observe(doc.documentElement);
  };
  frame.addEventListener("load", fit);
  fit();
}`;

const LOG_ATTRIBUTES = SPELLINGS.map((spelling) => `data-${spelling}-log`);

/**
 * The app's frame style, as a page with no picture viewer draws it. In the
 * app a click opens a picture whole, so a group shows its first picture and
 * thumbnails of the rest and any picture stops at 360 px tall; on the page no
 * click opens anything, so every picture draws whole at the body's width, or
 * its own when narrower: a group's pictures stack in order above its caption,
 * none hides behind the "+N" tile, and nothing invites a click. Each selector
 * is at least as specific as the app's group rule it overrides
 * (`frameStylesheet.ts`) and comes after it, so it wins. The app's line break
 * after the lead is an unmarked group's `::before`, which the page drops; a
 * group marked `data-inf-new` keeps `::before` for its New tag and breaks on
 * its `::after` up to six pictures, a zero-size item in the page's column.
 *
 * A proof log's line is a button that opens the log's text in the app; that
 * text is never on the page, so the line draws as its words
 * (`withLogLinesAsWords`).
 */
// i18n-exempt: a stylesheet, not words
const PAGE_FRAME_STYLE = `
img { max-height: none; cursor: auto; }
.inf-pictures { flex-direction: column; }
.inf-pictures:not([data-inf-new])::before { content: none; }
.inf-pictures > img:nth-of-type(n) {
  position: static; width: auto; height: auto; max-width: 100%; margin: 0 0 var(--space-2);
  object-fit: contain; border: 0; border-radius: 0; clip-path: none;
}
.inf-pictures:has(> img:nth-of-type(7))::after { content: none; }
button:is(${LOG_ATTRIBUTES.map((name) => `[${name}]`).join(", ")}) {
  padding: 0; border: 0; background: none; font: inherit; color: inherit; cursor: auto;
}`;

/** A button tag that names a proof log, whatever its other attributes. */
const LOG_BUTTON = new RegExp(`<button(?=\\s[^>]*\\b(?:${LOG_ATTRIBUTES.join("|")})=)`, "gi");

/** Each proof log's button disabled, so a press or a Tab finds nothing there. */
function withLogLinesAsWords(html: string): string {
  return html.replace(LOG_BUTTON, "<button disabled");
}

const STATE_WORDS: Record<ClientState, () => string> = {
  planned: m.clientCopyStatePlanned,
  "in-progress": m.clientCopyStateInProgress,
  waiting: m.clientCopyStateWaiting,
  finished: m.clientCopyStateFinished,
  "set-aside": m.clientCopyStateSetAside,
};

const STEP_WORDS = {
  done: m.clientCopyStepDone,
  current: m.clientCopyStepCurrent,
  next: m.clientCopyStepNext,
  skipped: m.clientCopyStepSkipped,
} as const;

/**
 * One card body as the frame's whole document. `fonts` lets the style's
 * typefaces load, as `data:` addresses only; a page that carries none leaves
 * the frame's policy as it was.
 */
export function frameDocument(
  body: string,
  style: string,
  language: string,
  fonts = false,
): string {
  const html = withLogLinesAsWords(cardBodyMarkup(body).html);
  const policy = `default-src 'none'; img-src data:; ${fonts ? "font-src data:; " : ""}style-src 'unsafe-inline'`;
  return (
    `<!doctype html><html lang="${escapeAttribute(language)}" dir="${textDirection(language)}"><head>` +
    `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">` +
    `<base target="_blank"><style>${style}\n${PAGE_FRAME_STYLE}</style></head><body>${html}</body></html>`
  );
}

/**
 * A page's content-security policy: pictures, and typefaces when the page
 * carries them, only as `data:`, and the one pinned script that sizes the
 * frames. The one home of the policy the client copy's pages and a card
 * export's page share.
 */
export function pagePolicy(fonts: boolean): string {
  const scriptHash = createHash("sha256").update(SIZE_SCRIPT).digest("base64");
  return (
    `default-src 'none'; style-src 'unsafe-inline'; img-src data:; ${fonts ? "font-src data:; " : ""}frame-src about:; ` +
    // i18n-exempt: a policy, not words
    `script-src 'sha256-${scriptHash}'`
  );
}

/** One card body's frame on a page: sandboxed so the body draws and can do no more. */
export function cardFrame(title: string, srcdoc: string): string {
  return (
    `<iframe class="card-body" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" ` +
    // i18n-exempt: markup, not words
    `title="${escapeAttribute(title)}" srcdoc="${escapeAttribute(srcdoc)}"></iframe>`
  );
}

function cardMarkup(card: ClientTask["cards"][number], style: string, language: string): string {
  const chosen = card.actions.find((action) => action.chosen);
  const lines = [
    chosen ? `<p>${escapeText(m.clientCopyChosen({ choice: chosen.label }))}</p>` : "",
    ...card.answers.map(
      (answer) =>
        `<p>${escapeText(m.clientCopyAnswers({ answers: answer.picked.join(", ") }))}</p>`,
    ),
    `<p class="muted">${escapeText(m.clientCopyClosed({ date: formatDate(card.closedAt, { dateStyle: "long" }) }))}</p>`,
  ].join("");
  return (
    `<article class="card"><h4>${escapeText(card.title)}</h4>` +
    cardFrame(card.title, frameDocument(card.body, style, language)) +
    `${lines}</article>`
  );
}

function taskMarkup(task: ClientTask, style: string, language: string): string {
  const steps = task.steps.length
    ? `<h3>${escapeText(m.clientCopyProgress())}</h3><ol class="steps">${task.steps
        .map(
          (step) =>
            `<li class="${step.state}">${escapeText(step.label)} <span class="muted">${escapeText(STEP_WORDS[step.state]())}</span></li>`,
        )
        .join("")}</ol>`
    : "";
  const changes = task.changes.length
    ? `<h3>${escapeText(m.clientCopyChanges())}</h3><ul>${task.changes
        .map(
          (change) =>
            `<li><a href="${escapeAttribute(change.url)}" rel="noopener noreferrer" target="_blank">${escapeText(m.clientCopyChange({ number: String(change.number) }))}</a></li>`,
        )
        .join("")}</ul>`
    : "";
  return (
    `<section class="task"><h2>${escapeText(task.title)}</h2>` +
    `<p class="state">${escapeText(STATE_WORDS[task.state]())}</p>${steps}` +
    `<h3>${escapeText(m.clientCopyDecisions())}</h3>` +
    `${task.cards.map((card) => cardMarkup(card, style, language)).join("")}${changes}</section>`
  );
}

/**
 * The page for a projection. `style` is the app's own look, handed over by
 * the host (the core imports no renderer file); `title` is the caller's own
 * heading, since the projection names no project.
 */
export function renderClientCopy(
  copy: ClientCopy,
  options: { title?: string | undefined; style: string },
): string {
  const language = currentLanguage();
  const title = options.title?.trim() || m.clientCopyHeading();
  const policy = pagePolicy(false);
  const pageStyle = `${options.style}
body{margin:0;padding:2rem 1rem;background:var(--bg-0);color:var(--fg-1)}
main{max-width:52rem;margin:0 auto}
.card{margin:1rem 0;padding:1rem;border:1px solid var(--line-1);border-radius:8px;background:var(--bg-1)}
iframe.card-body{width:100%;min-height:6rem;border:0;display:block}
.muted{color:var(--fg-3)}`;
  const body = copy.tasks.length
    ? copy.tasks.map((task) => taskMarkup(task, options.style, language)).join("")
    : `<p>${escapeText(m.clientCopyEmpty())}</p>`;
  return (
    `<!doctype html><html lang="${escapeAttribute(language)}" dir="${textDirection(language)}"><head>` +
    `<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<meta http-equiv="Content-Security-Policy" content="${policy}">` +
    `<title>${escapeText(title)}</title><style>${pageStyle}</style></head>` +
    `<body><main><h1>${escapeText(title)}</h1>${body}</main><script>${SIZE_SCRIPT}</script></body></html>\n`
  );
}
