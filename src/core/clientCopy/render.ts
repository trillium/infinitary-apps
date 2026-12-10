import { createHash } from "node:crypto";
import { cardBodyMarkup } from "@shared/cardBodyMarkup";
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
 * draws as it did in the app and can do no more than draw.
 */

const escapeText = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttribute = (text: string): string => escapeText(text).replace(/"/g, "&quot;");

/** Fixed text, so the page's policy can name its hash and nothing else may run. */
// i18n-exempt: page script, read by a browser
const SIZE_SCRIPT = `for (const frame of document.querySelectorAll("iframe.card-body")) {
  const fit = () => {
    const doc = frame.contentDocument;
    if (doc?.documentElement) frame.style.height = doc.documentElement.scrollHeight + "px";
  };
  frame.addEventListener("load", fit);
  fit();
}`;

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

function frameDocument(body: string, style: string, language: string): string {
  const { html } = cardBodyMarkup(body);
  const policy = "default-src 'none'; img-src data:; style-src 'unsafe-inline'";
  return (
    `<!doctype html><html lang="${escapeAttribute(language)}" dir="${textDirection(language)}"><head>` +
    `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">` +
    `<base target="_blank"><style>${style}</style></head><body>${html}</body></html>`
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
    `<iframe class="card-body" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" ` +
    // i18n-exempt: markup, not words
    `title="${escapeAttribute(card.title)}" srcdoc="${escapeAttribute(frameDocument(card.body, style, language))}"></iframe>` +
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
  const scriptHash = createHash("sha256").update(SIZE_SCRIPT).digest("base64");
  const policy =
    `default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-src about:; ` +
    // i18n-exempt: a policy, not words
    `script-src 'sha256-${scriptHash}'`;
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
