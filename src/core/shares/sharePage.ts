import { cardBodyMarkup, escapeHtml } from "@shared/cardBodyMarkup";
import { CARD_PICTURE_HOST } from "@shared/cardPictures";
import type { CardMessageWho } from "@shared/cards";
import { APP_FRAME_SCHEME } from "@shared/csp";
import { currentLanguage } from "@shared/i18n/current";
import { formatDateTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { wordSaidMarks } from "@shared/i18n/said";
import { SHARE_BODY_SANDBOX } from "@shared/plugins/containment";
import type { ShareDepth } from "@shared/shareLinks";
import type { TaskStatus } from "@shared/tasks";

/**
 * The share page's documents (docs/share-links.md), built from the facts the
 * listener read for one link: plain markup with no script, every word the
 * app's own or escaped. Every address is relative to the link's own path
 * (`/s/<key>/`), so the page reads the same behind any proxy.
 */

export type SharedTask = { id: string; key: string; title: string; status: TaskStatus };
export type SharedCardRow = { id: string; title: string; open: boolean; at: number };
export type SharedMessage = { who: CardMessageWho; text: string; at: number };
export type SharedReport = { at: number; text: string };

/** One task and the cards of it the link shows. */
export type SharedSection = { task?: SharedTask; cards: SharedCardRow[] };

const STATE_WORDS: Record<TaskStatus, () => string> = {
  open: () => m.shareTaskOpen(),
  active: () => m.shareTaskActive(),
  done: () => m.shareTaskDone(),
  dropped: () => m.shareTaskDropped(),
};

const WHO_WORDS: Record<CardMessageWho, () => string> = {
  captain: () => m.shareWhoCaptain(),
  crewmate: () => m.shareWhoCrewmate(),
  firstmate: () => m.shareWhoFirstmate(),
  host: () => m.shareWhoHost(),
};

/** The page's look: the design system's colors and type, dark unless the browser asks for light. */
const PAGE_STYLE = `
:root {
  color-scheme: dark light;
  --bg-0: #05070d; --bg-1: #0a0e18; --bg-2: #0f1424; --bg-3: #161c30;
  --line-1: rgba(150, 180, 255, 0.2); --line-2: rgba(150, 180, 255, 0.24);
  --fg-1: #e9eef8; --fg-2: #98a4bd; --fg-3: #7a86a0;
  --accent: #7fdcff; --accent-dim: rgba(127, 220, 255, 0.14);
  --ok: #7fdcff; --ok-dim: rgba(127, 220, 255, 0.14);
  --warn: #ffa257; --warn-dim: rgba(255, 162, 87, 0.14);
  --danger: #ff6b52; --danger-dim: rgba(255, 107, 82, 0.12);
  --hot: #ffa257; --captain: #b99aff; --idle: #5d6884;
  --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px; --space-5: 24px; --space-6: 32px;
  --radius-xs: 3px; --radius-s: 6px; --radius-m: 10px; --radius-l: 16px;
  --font-ui: system-ui, sans-serif; --font-text: system-ui, sans-serif;
  --font-mono: ui-monospace, monospace;
  --text-xs: 11px; --text-sm: 12.5px; --text-base: 14px; --text-md: 16px; --text-lg: 20px;
  --dur-fast: 0s; --dur-med: 0s; --dur-slow: 0s;
}
@media (prefers-color-scheme: light) {
  :root {
    --bg-0: #eef1f7; --bg-1: #f7f9fc; --bg-2: #ffffff; --bg-3: #e7ecf5;
    --line-1: rgba(30, 50, 90, 0.18); --line-2: rgba(30, 50, 90, 0.26);
    --fg-1: #151b2b; --fg-2: #4d5a75; --fg-3: #6c7891;
    --accent: #0e8fd0; --accent-dim: rgba(14, 143, 208, 0.1);
    --ok: #0e8fd0; --ok-dim: rgba(14, 143, 208, 0.1);
    --warn: #d97a1f; --warn-dim: rgba(217, 122, 31, 0.12);
    --danger: #cf4a2e; --danger-dim: rgba(207, 74, 46, 0.1);
    --hot: #d97a1f; --captain: #7254c9; --idle: #8b96ad;
  }
}
* { box-sizing: border-box; }
html, body { margin: 0; }
body { font: var(--text-base)/1.55 var(--font-text); color: var(--fg-2); background: var(--bg-0); }
a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }
h1, h2, h3 { color: var(--fg-1); font-weight: 500; line-height: 1.2; margin: 0 0 var(--space-2); }
h1 { font-size: var(--text-lg); }
h2 { font-size: var(--text-md); }
p, ul, ol { margin: 0 0 var(--space-2); }
`;

const SHELL_STYLE = `${PAGE_STYLE}
.share { max-inline-size: 880px; margin-inline: auto; padding: var(--space-6) var(--space-4); }
.share-for, .share-meta, .share-foot { color: var(--fg-3); font-size: var(--text-sm); }
.share-section { margin-block: var(--space-5); padding-block-start: var(--space-4); border-block-start: 1px solid var(--line-1); }
.share-list { list-style: none; padding: 0; margin: 0; }
.share-list > li { display: flex; gap: var(--space-2); align-items: baseline; padding-block: var(--space-1); }
.share-list .share-title { flex: 1 1 auto; color: var(--fg-1); }
.share-state { flex: none; font-size: var(--text-xs); color: var(--fg-3); border: 1px solid var(--line-1); border-radius: var(--radius-s); padding-inline: var(--space-1); }
.share-key { font-family: var(--font-mono); color: var(--fg-3); }
/* The drag corner sits in the bottom end corner, which stays square enough to hold it. */
.share-body-box { resize: vertical; overflow: hidden; min-block-size: 96px; border: 1px solid var(--line-1); border-radius: var(--radius-l); border-end-end-radius: var(--radius-xs); background: var(--bg-2); }
.share-body { display: block; inline-size: 100%; block-size: 100%; border: 0; }
.share-alone { margin-block-start: var(--space-2); }
.share-entry { margin-block: var(--space-3); padding: var(--space-3); background: var(--bg-1); border: 1px solid var(--line-1); border-radius: var(--radius-m); }
.share-entry > :last-child { margin-block-end: 0; }
.share-foot { margin-block-start: var(--space-6); }
`;

/**
 * A card body's dress outside the app: the frame's rules a body leans on
 * (headings, figures, pictures, details and the inf- classes). Its buttons do
 * nothing without a script, so they are not shown, and its fields are still.
 */
const BODY_STYLE = `${PAGE_STYLE}
body { padding: var(--space-4); background: var(--bg-2); }
figure { margin: 0 0 var(--space-2); }
figcaption { font-size: var(--text-sm); color: var(--fg-3); margin-block-start: var(--space-1); }
img { display: block; max-inline-size: 100%; block-size: auto; max-block-size: 360px; object-fit: contain; background: var(--bg-1); margin-block-end: var(--space-2); }
svg { max-inline-size: 100%; block-size: auto; color: var(--fg-2); fill: currentColor; font-family: var(--font-ui); font-size: var(--text-sm); }
svg :is(path, polyline, line):not([fill]):not([style*="fill"]) { fill: none; }
details { border: 1px solid var(--line-1); border-radius: var(--radius-m); padding: var(--space-2) var(--space-3); margin: 0 0 var(--space-2); }
summary { cursor: pointer; color: var(--fg-1); font-weight: 500; }
details[open] > summary { margin-block-end: var(--space-2); }
blockquote { margin: 0 0 var(--space-2); padding-inline-start: var(--space-3); border-inline-start: 1px solid var(--line-1); }
mark { color: var(--fg-1); background: var(--accent-dim); border-radius: var(--radius-xs); padding-inline: var(--space-1); }
kbd, code, pre, .inf-mono { font-family: var(--font-mono); font-size: var(--text-sm); }
pre { white-space: pre-wrap; background: var(--bg-1); padding: var(--space-2); border-radius: var(--radius-s); }
kbd { background: var(--bg-3); border: 1px solid var(--line-1); border-radius: var(--radius-s); padding-inline: var(--space-1); }
table { border-collapse: collapse; margin: 0 0 var(--space-2); }
th, td { text-align: start; padding: var(--space-1) var(--space-2); border-block-end: 1px solid var(--line-1); }
th { color: var(--fg-1); font-weight: 500; }
fieldset { border: 1px solid var(--line-1); border-radius: var(--radius-m); margin: 0 0 var(--space-2); }
legend { color: var(--fg-1); }
input, select, textarea { pointer-events: none; }
button, [data-inf-action], [data-inf-draft] { display: none; }
.inf-muted { color: var(--fg-3); }
.inf-row { display: flex; gap: var(--space-2); align-items: baseline; flex-wrap: wrap; }
.inf-grid { display: grid; gap: var(--space-2); grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); }
.inf-panel { background: var(--bg-1); border: 1px solid var(--line-1); border-radius: var(--radius-m); padding: var(--space-3); }
.inf-facts { display: grid; gap: var(--space-1); margin: 0 0 var(--space-2); }
.inf-pictures { display: flex; flex-wrap: wrap; gap: var(--space-2); }
`;

function documentOf(title: string, style: string, body: string): string {
  return `<!doctype html><html lang="${escapeHtml(currentLanguage())}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>${escapeHtml(title)}</title><style>${style}</style></head><body>${body}</body></html>`;
}

/** Prose a person wrote: escaped, a blank line a new paragraph and a line break kept. */
function prose(text: string): string {
  return text
    .split(/\n{2,}/)
    .filter((paragraph) => paragraph.trim() !== "")
    .map((paragraph) => `<p>${escapeHtml(paragraph).replaceAll("\n", "<br>")}</p>`)
    .join("");
}

function shell(input: { title: string; forWhom: string; back?: string; main: string }): string {
  const back = input.back ? `<p><a href="${input.back}">${escapeHtml(m.shareBack())}</a></p>` : "";
  return documentOf(
    input.title,
    SHELL_STYLE,
    `<main class="share">${back}<p class="share-for">${escapeHtml(m.shareForWhom({ name: input.forWhom }))}</p>${input.main}<p class="share-foot">${escapeHtml(m.shareFoot())}</p></main>`,
  );
}

function stateTag(words: string): string {
  return `<span class="share-state">${escapeHtml(words)}</span>`;
}

function cardList(cards: readonly SharedCardRow[], depth: ShareDepth, prefix: string): string {
  if (cards.length === 0) return `<p class="share-meta">${escapeHtml(m.shareNoCards())}</p>`;
  const items = cards
    .map((card) => {
      const title = escapeHtml(card.title);
      const named =
        depth === "titles"
          ? `<span class="share-title">${title}</span>`
          : `<a class="share-title" href="${prefix}c/${encodeURIComponent(card.id)}">${title}</a>`;
      return `<li data-share-card="${escapeHtml(card.id)}">${named}${stateTag(card.open ? m.shareCardOpen() : m.shareCardClosed())}</li>`;
    })
    .join("");
  return `<ul class="share-list">${items}</ul>`;
}

function taskHeading(task: SharedTask, depth: ShareDepth, prefix: string, tag: "h1" | "h2") {
  const words = `<span class="share-key">${escapeHtml(task.key)}</span> ${escapeHtml(task.title)}`;
  const named =
    depth === "titles" || tag === "h1"
      ? words
      : `<a href="${prefix}t/${encodeURIComponent(task.id)}">${words}</a>`;
  return `<${tag}>${named} ${stateTag(STATE_WORDS[task.status]())}</${tag}>`;
}

/** The link's front page: a project's tasks with their cards, or the picked cards. */
export function indexPage(input: {
  title: string;
  forWhom: string;
  depth: ShareDepth;
  sections: readonly SharedSection[];
  project: boolean;
}): string {
  const sections =
    input.sections.length === 0
      ? `<p class="share-meta">${escapeHtml(input.project ? m.shareNoTasks() : m.shareNoCards())}</p>`
      : input.sections
          .map(
            (section) =>
              `<section class="share-section"${section.task ? ` data-share-task="${escapeHtml(section.task.id)}"` : ""}>${section.task ? taskHeading(section.task, input.depth, "", "h2") : ""}${cardList(section.cards, input.depth, "")}</section>`,
          )
          .join("");
  return shell({
    title: input.title,
    forWhom: input.forWhom,
    main: `<h1>${escapeHtml(input.title)}</h1>${sections}`,
  });
}

/** One task: its cards the link shows, and at depth `thread` its reports, oldest first. */
export function taskPage(input: {
  forWhom: string;
  depth: ShareDepth;
  task: SharedTask;
  cards: readonly SharedCardRow[];
  reports: readonly SharedReport[] | undefined;
}): string {
  const reports =
    input.reports && input.reports.length > 0
      ? `<section class="share-section" data-share-reports=""><h2>${escapeHtml(m.shareReports())}</h2>${input.reports
          .map(
            (report) =>
              `<article class="share-entry"><p class="share-meta">${escapeHtml(formatDateTime(report.at))}</p>${prose(report.text)}</article>`,
          )
          .join("")}</section>`
      : "";
  return shell({
    title: input.task.title,
    forWhom: input.forWhom,
    back: "../",
    // i18n-exempt: markup only; its words come from the catalog and the cards
    main: `${taskHeading(input.task, input.depth, "../", "h1")}<section class="share-section">${cardList(input.cards, input.depth, "../")}</section>${reports}`,
  });
}

/** One card: its body in a frame with no script, and at depth `thread` its thread. */
export function cardPage(input: {
  forWhom: string;
  card: SharedCardRow & { body: string };
  task?: SharedTask;
  thread: readonly SharedMessage[] | undefined;
}): string {
  const id = encodeURIComponent(input.card.id);
  const task = input.task
    ? `<p class="share-meta"><a href="../t/${encodeURIComponent(input.task.id)}"><span class="share-key">${escapeHtml(input.task.key)}</span> ${escapeHtml(input.task.title)}</a></p>`
    : "";
  const thread =
    input.thread && input.thread.length > 0
      ? `<section class="share-section" data-share-thread=""><h2>${escapeHtml(m.shareThread())}</h2>${input.thread
          .map(
            (line) =>
              `<article class="share-entry"><p class="share-meta">${escapeHtml(WHO_WORDS[line.who]())} · ${escapeHtml(formatDateTime(line.at))}</p>${prose(line.text)}</article>`,
          )
          .join("")}</section>`
      : "";
  return shell({
    title: input.card.title,
    forWhom: input.forWhom,
    back: "../",
    // i18n-exempt: markup only; its words come from the catalog and the cards
    main: `${task}<h1>${escapeHtml(input.card.title)} ${stateTag(input.card.open ? m.shareCardOpen() : m.shareCardClosed())}</h1><p class="share-meta">${escapeHtml(formatDateTime(input.card.at))}</p><div class="share-body-box" style="block-size: ${bodyBlockSize(input.card.body)}"><iframe class="share-body" sandbox="${SHARE_BODY_SANDBOX}" src="../b/${id}" title="${escapeHtml(input.card.title)}" referrerpolicy="no-referrer"></iframe></div><p class="share-alone"><a href="../b/${id}">${escapeHtml(m.shareOpenAlone())}</a></p>${thread}`,
  });
}

/**
 * A frame cannot grow to fit its body without a script, so the card page
 * guesses the frame's starting height from the body's markup: a line per 80
 * characters of words and one per block, or most of the screen when the body
 * holds a picture, drawing or table. The reader drags the frame's corner for
 * more, or opens the card by itself.
 */
function bodyBlockSize(body: string): string {
  if (/<(?:img|svg|figure|table|video|canvas|iframe|details)\b/i.test(body)) return "75vh";
  const words = body
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim().length;
  const blocks = (body.match(/<(?:p|li|h[1-6]|pre|blockquote|dt|dd|tr|div)\b/gi) ?? []).length;
  const lines = Math.max(2, Math.ceil(words / 80) + blocks);
  return `min(75vh, calc(${lines} * 1.6em + 3rem))`;
}

const PICTURE_PREFIX = `${APP_FRAME_SCHEME}://${CARD_PICTURE_HOST}/`;

/**
 * A card's body as its own document: the app's own words worded in this
 * computer's language, and each verified picture named by the link's own
 * picture path for this card, which serves only the pictures the body names.
 */
export function bodyDocument(input: { cardId: string; title: string; body: string }): string {
  const markup = cardBodyMarkup(wordSaidMarks(input.body)).html.replaceAll(
    PICTURE_PREFIX,
    `../p/${encodeURIComponent(input.cardId)}/`,
  );
  return documentOf(input.title, BODY_STYLE, markup);
}

/** Whether a card's body names this picture, so its page may serve it. */
export function bodyNamesPicture(body: string, name: string): boolean {
  return body.includes(`${PICTURE_PREFIX}${name}`);
}

/** The one answer for every link that opens nothing: removed, ended, wrong or never made. */
export function notFoundPage(): string {
  return documentOf(
    m.shareNotFoundTitle(),
    SHELL_STYLE,
    `<main class="share"><h1>${escapeHtml(m.shareNotFoundTitle())}</h1><p>${escapeHtml(m.shareNotFound())}</p></main>`,
  );
}
