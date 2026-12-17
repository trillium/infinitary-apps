import { createHash } from "node:crypto";
import { escapeHtml } from "@shared/cardBodyMarkup";
import { footerGroups } from "@shared/cardFooter";
import { CARD_PAGE_KEY_FRAGMENT, CARD_PAGE_KEY_HEADER } from "@shared/cardPages";
import {
  type Card,
  type CardAction,
  type CardMessage,
  type PastCard,
  RISK_DIMENSIONS,
  type RiskAssessment,
  type RiskDimension,
  type RiskLevel,
} from "@shared/cards";
import { currentLanguage } from "@shared/i18n/current";
import { textDirection } from "@shared/i18n/languages";
import * as m from "@shared/i18n/messages.generated";
import type { RequiredAction } from "@shared/requiredActions";
import { THROUGH_THE_PAGE, throughName } from "@shared/through";
import { FIELD, frameDocument, questionMarkup } from "../connector/answerPage";
import { askedOf } from "../connector/windowAnswers";

/**
 * The card page's documents (docs/card-pages.md): one static shell, the same
 * for every address so it says nothing about which pages exist, and one
 * section per card that the shell's script asks for with the page's key. A
 * card's body draws in a frame that runs nothing, as on a client's answer
 * page; its pictures travel inline, since a request for one could not carry
 * the key.
 */

// i18n-exempt: page script, read by a browser
const SCRIPT = `const root = document.getElementById("page");
const pageId = location.pathname.split("/")[2];
const stored = "card-page-key:" + pageId;
const given = new URLSearchParams(location.hash.slice(1)).get("${CARD_PAGE_KEY_FRAGMENT}");
if (given) {
  sessionStorage.setItem(stored, given);
  history.replaceState(null, "", location.pathname);
}
const key = sessionStorage.getItem(stored) || "";
const call = (path, init) =>
  fetch("/api/" + pageId + path, { cache: "no-store", ...init, headers: { ...(init && init.headers), "${CARD_PAGE_KEY_HEADER}": key } });
const text = (id) => document.getElementById(id).content.cloneNode(true);
const gone = () => root.replaceChildren(text("gone"));
function fit(within) {
  for (const frame of within.querySelectorAll("iframe.card-body")) {
    let watched = null;
    const size = () => {
      const doc = frame.contentDocument;
      if (!doc || !doc.body) return;
      frame.style.height = Math.ceil(doc.body.getBoundingClientRect().height) + "px";
      if (watched === doc) return;
      watched = doc;
      doc.documentElement.style.overflow = "hidden";
      new ResizeObserver(size).observe(doc.documentElement);
    };
    frame.addEventListener("load", size);
    size();
  }
}
const sectionOf = (element) => element.closest("[data-card]");
const cardPath = (section) => "/c/" + encodeURIComponent(section.dataset.card);
function show(section, name) {
  const line = section.querySelector('[data-line="' + name + '"]');
  if (line) line.hidden = false;
}
// What was picked and typed outlives a redraw of the same version of the card.
function carry(from, to, sent) {
  if (from.dataset.version !== to.dataset.version) return;
  for (const form of from.querySelectorAll("form[data-send]")) {
    if (form.dataset.send === sent) continue;
    const next = to.querySelector('form[data-send="' + form.dataset.send + '"]');
    if (!next) continue;
    for (const field of form.elements) {
      if (!field.name || field.type === "hidden" || field.type === "button" || field.type === "submit") continue;
      const picks = field.type === "radio" || field.type === "checkbox";
      const twin = [...next.elements].find((one) => one.name === field.name && (!picks || one.value === field.value));
      if (!twin) continue;
      if (picks) twin.checked = field.checked;
      else twin.value = field.value;
    }
  }
}
function swap(section, html, path) {
  const holder = document.createElement("template");
  holder.innerHTML = html;
  const next = holder.content.firstElementChild;
  // A reply that went leaves its box empty; a refused one keeps the words.
  carry(section, next, path === "/reply" && !next.querySelector("[data-refused]") ? "reply" : "");
  section.replaceWith(next);
  fit(next);
}
let sending = 0;
async function send(section, path, init) {
  sending += 1;
  for (const line of section.querySelectorAll("[data-line]")) line.hidden = true;
  for (const button of section.querySelectorAll("button")) button.disabled = true;
  try {
    const answer = await call(cardPath(section) + path, init);
    if (answer.status === 404) return gone();
    if (answer.status === 409) return show(section, "changed");
    if (!answer.ok) return show(section, "failed");
    swap(section, await answer.text(), path);
  } catch {
    show(section, "failed");
  } finally {
    sending -= 1;
    for (const button of section.querySelectorAll("button")) button.disabled = false;
  }
}
root.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.target;
  // Only a pressed button decides a card: Enter in a field never does.
  if (form.dataset.send !== "press") post(form);
});
function post(form, button) {
  const body = new URLSearchParams(new FormData(form));
  if (button) body.set(button.name, button.value);
  send(sectionOf(form), "/" + form.dataset.send, { method: "POST", body });
}
root.addEventListener("click", async (event) => {
  const choice = event.target.closest("button[name]");
  if (choice) return post(choice.form, choice);
  const button = event.target.closest("[data-act]");
  if (!button) return;
  const section = sectionOf(button);
  const act = button.dataset.act;
  if (act === "reload") return send(section, "", {});
  if (act === "phone") return send(section, "/phone", { method: "POST" });
  if (act === "note-done") return send(section, "/note-done", { method: "POST", body: new URLSearchParams({ version: section.dataset.version }) });
  const answer = await call(cardPath(section) + "/files/" + encodeURIComponent(button.dataset.file));
  if (!answer.ok) return show(section, "failed");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await answer.blob());
  link.download = button.textContent;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
});
let timer;
async function watch() {
  if (sending || document.visibilityState !== "visible") return;
  // With every card closed the page has ended; what it shows stays up.
  if (!root.querySelector('[data-card]:not([data-stamp="closed"])')) return clearInterval(timer);
  const answer = await call("/state").catch(() => null);
  if (!answer) return;
  if (answer.status === 404) return sending ? undefined : gone();
  if (!answer.ok) return;
  const stamps = await answer.json();
  for (const section of root.querySelectorAll("[data-card]")) {
    const now = stamps[section.dataset.card];
    if (now === undefined || now === section.dataset.stamp) continue;
    if (now === "closed") send(section, "", {});
    else show(section, "reload");
  }
}
async function load() {
  try {
    const answer = await call("");
    if (!answer.ok) return gone();
    root.innerHTML = await answer.text();
    fit(root);
    timer = setInterval(watch, 5000);
  } catch {
    root.replaceChildren(text("failed"));
  }
}
load();`;

const SCRIPT_HASH = createHash("sha256").update(SCRIPT).digest("base64");

/**
 * The page's policy: its own script alone, requests to its own server, and
 * pictures only inline. A card's frame inherits it and adds its own.
 */
// i18n-exempt: a policy, not words
export const CARD_PAGE_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-src about:; " +
  `connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; script-src 'sha256-${SCRIPT_HASH}'`;

// i18n-exempt: a stylesheet, not words
const PAGE_STYLE = `
body{margin:0;padding:1.5rem 1rem;background:var(--bg-0);color:var(--fg-1)}
main{max-width:52rem;margin:0 auto}
a{color:var(--accent)}
.card{margin:1rem 0;padding:1rem;border:1px solid var(--line-1);border-radius:8px;background:var(--bg-1);overflow-wrap:anywhere}
.card h2{margin:0 0 .75rem}
iframe.card-body{width:100%;height:2rem;border:0;display:block}
h3{margin:1.25rem 0 .25rem}
form{margin:1rem 0 0}
.muted{color:var(--fg-3)}
.notice{margin:.75rem 0;padding:.5rem .75rem;border:1px solid var(--line-1);border-radius:8px;background:var(--bg-2)}
.notice[hidden]{display:none}
fieldset{margin:1rem 0;padding:.75rem 1rem;border:1px solid var(--line-1);border-radius:8px;min-width:0}
legend{font-weight:600;color:var(--fg-1)}
label{display:block;margin:.25rem 0}
textarea,input[type=text]{width:100%;box-sizing:border-box;padding:.5rem;font:inherit;color:var(--fg-1);background:var(--bg-0);border:1px solid var(--line-1);border-radius:6px}
.buttons{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.75rem}
button{padding:.5rem 1rem;font:inherit;color:var(--fg-1);background:var(--bg-2);border:1px solid var(--line-1);border-radius:6px;cursor:pointer}
button.default{border-color:var(--accent);color:var(--accent)}
button.danger{border-color:var(--danger);color:var(--danger)}
button:focus-visible,a:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
button[disabled]{opacity:.5;cursor:progress}
details{margin:.75rem 0}
summary{cursor:pointer;color:var(--fg-2)}
pre{white-space:pre-wrap}`;

const attr = escapeHtml;
const line = (name: string, words: string) =>
  `<p class="notice" role="status" data-line="${name}" hidden>${escapeHtml(words)}</p>`;

export function shellDocument(style: string): string {
  const language = currentLanguage();
  return (
    `<!doctype html><html lang="${attr(language)}" dir="${textDirection(language)}"><head>` +
    `<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<meta name="robots" content="noindex"><title>${escapeHtml(m.cardPageNoteMeta())}</title>` +
    `<style>${style}\n${PAGE_STYLE}</style></head><body><main id="page"></main>` +
    `<template id="gone"><h1>${escapeHtml(m.clientAnswerNotFound())}</h1></template>` +
    `<template id="failed"><p class="notice" role="alert">${escapeHtml(m.cardPageFailed())}</p></template>` +
    `<script>${SCRIPT}</script></body></html>\n`
  );
}

export function headingMarkup(title: string, why: string | undefined): string {
  return `<h1>${escapeHtml(title)}</h1>${why ? `<p class="muted">${escapeHtml(why)}</p>` : ""}`;
}

const RISK_NAMES: Record<RiskDimension, () => string> = {
  blast: () => m.riskBlast(),
  behavior: () => m.riskBehavior(),
  undo: () => m.riskUndo(),
  evidence: () => m.riskEvidence(),
  sensitivity: () => m.riskSensitivity(),
  novelty: () => m.riskNovelty(),
  deps: () => m.riskDeps(),
};
const RISK_LEVEL_NAMES: Record<RiskLevel, () => string> = {
  low: () => m.riskLow(),
  medium: () => m.riskMedium(),
  high: () => m.riskHigh(),
};

function riskMarkup(risk: RiskAssessment | undefined): string {
  if (!risk) return "";
  const rows = RISK_DIMENSIONS.map(
    (name) =>
      `<li><strong>${escapeHtml(RISK_NAMES[name]())}</strong>: ${escapeHtml(RISK_LEVEL_NAMES[risk.declared[name].level]())} <span class="muted">${escapeHtml(risk.declared[name].why)}</span></li>`,
  ).join("");
  return `<details open><summary>${escapeHtml(m.cardPageRisk())}</summary><ul>${rows}</ul></details>`;
}

function stepsMarkup(steps: readonly RequiredAction[] | undefined): string {
  if (!steps?.length) return "";
  const rows = steps
    .map(
      (step) =>
        `<li><strong>${escapeHtml(step.title)}</strong> <span class="muted">${escapeHtml(step.target)}</span>` +
        `<div>${escapeHtml(step.consequence)}</div>` +
        `<ol>${step.instructions.map((one) => `<li>${escapeHtml(one)}</li>`).join("")}</ol>` +
        `<div class="muted">${escapeHtml(m.cardPageDoneWhen({ criterion: step.criterion }))}</div></li>`,
    )
    .join("");
  return `<details open><summary>${escapeHtml(m.cardPageSteps())}</summary><ul>${rows}</ul></details>`;
}

function filesMarkup(files: Card["files"]): string {
  if (!files?.length) return "";
  const rows = files
    .map(
      (file) =>
        `<button type="button" data-act="file" data-file="${attr(file.id)}">${escapeHtml(file.name)}</button>`,
    )
    .join("");
  return `<h3>${escapeHtml(m.taskTabFiles())}</h3><div class="buttons">${rows}</div>`;
}

const WHO: Record<CardMessage["who"], () => string> = {
  captain: () => m.planStepYou(),
  firstmate: () => m.settingsUsageScopeFirstmate(),
  crewmate: () => m.shellConversationCrewmate(),
  host: () => "Infinitary", // i18n-exempt: the app's name
};

function messagesMarkup(messages: readonly CardMessage[]): string {
  if (messages.length === 0) return "";
  const rows = messages
    .map((message) => {
      const from = !message.through
        ? ""
        : message.through === THROUGH_THE_PAGE
          ? m.cardThreadFromCardPage()
          : m.cardThreadFromCommand({ command: throughName(message.through) });
      return `<p><strong>${escapeHtml(WHO[message.who]())}</strong>${from ? ` <span class="muted">${escapeHtml(from)}</span>` : ""}<br>${escapeHtml(message.text)}</p>`;
    })
    .join("");
  return `<h3>${escapeHtml(m.cardPageMessages())}</h3>${rows}`;
}

function frameMarkup(title: string, body: string, style: string): string {
  return (
    `<iframe class="card-body" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" ` +
    // i18n-exempt: markup, not words
    `title="${attr(title)}" srcdoc="${attr(frameDocument(body, style, "data:"))}"></iframe>`
  );
}

/**
 * A button this page never presses: Secrets asks a device to approve a use,
 * keep a value or bring one in, which a plain page is not (docs/secrets.md).
 * Saying no to one presses like any button.
 */
export function approvedElsewhere(action: CardAction): boolean {
  return (
    action.effect?.kind === "host" &&
    action.effect.op.startsWith("secrets-") &&
    !action.declines &&
    !action.id.startsWith("deny:")
  );
}

export type SectionNotice =
  | { kind: "missing"; questions: string }
  | { kind: "done"; choice: string; opens?: { screen: string; webView?: string } }
  | { kind: "refused"; reason: string }
  | { kind: "phone-sent"; phone: string }
  | { kind: "phone-none" };

function noticeMarkup(notice: SectionNotice | undefined): string {
  if (!notice) return "";
  const words =
    notice.kind === "missing"
      ? m.cardPageMissing({ questions: notice.questions })
      : notice.kind === "done"
        ? m.cardPageDone({ choice: notice.choice })
        : notice.kind === "refused"
          ? m.cardPageRefused({ reason: notice.reason })
          : notice.kind === "phone-sent"
            ? m.cardPagePhoneSent({ phone: notice.phone })
            : m.cardPagePhoneNone();
  let opens = "";
  if (notice.kind === "done" && notice.opens) {
    const { screen, webView } = notice.opens;
    opens =
      ` ${escapeHtml(m.cardPageOpensScreen({ screen }))}` +
      (webView
        ? ` <a href="${attr(webView)}" target="_blank" rel="noreferrer">${escapeHtml(m.cardPageWebView())}</a>`
        : "");
  }
  const refused = notice.kind === "refused" || notice.kind === "missing" ? " data-refused" : "";
  return `<p class="notice" role="alert"${refused}>${escapeHtml(words)}${opens}</p>`;
}

function sectionShell(
  cardId: string,
  stamp: string,
  version: string,
  title: string,
  inner: string,
): string {
  return (
    `<section class="card" data-card="${attr(cardId)}" data-stamp="${attr(stamp)}" data-version="${attr(version)}" aria-label="${attr(title)}">` +
    `<h2>${escapeHtml(title)}</h2>${inner}` +
    `</section>`
  );
}

const statusLines = () =>
  line("failed", m.cardPageFailed()) +
  line("changed", m.cardPageChanged()) +
  `<p class="notice" role="status" data-line="reload" hidden><button type="button" data-act="reload">${escapeHtml(m.cardBrowserReload())}</button></p>`;

const replyForm = () =>
  `<form data-send="reply"><label>${escapeHtml(m.noticeReply())}<textarea name="${FIELD.words}" rows="2" required></textarea></label>` +
  `<div class="buttons"><button type="submit">${escapeHtml(m.cardPageReplySend())}</button></div></form>`;

export function openSection(input: {
  card: Card;
  body: string;
  style: string;
  stamp: string;
  version: string;
  messages: readonly CardMessage[];
  notice?: SectionNotice;
}): string {
  const { card, body, style, stamp, version, messages, notice } = input;
  const actions = card.actions ?? [];
  const pressable = actions.filter((action) => !approvedElsewhere(action));
  const buttons = footerGroups(pressable)
    .flatMap((group) => group.actions)
    .map((action) => {
      const classes = [
        action.default ? "default" : "",
        action.danger || action.variant === "danger" ? "danger" : "",
      ]
        .filter(Boolean)
        .join(" ");
      return `<button type="button" name="${FIELD.button}" value="${attr(action.id)}" class="${classes}">${escapeHtml(action.label)}</button>`;
    })
    .join("");
  const phone =
    pressable.length < actions.length
      ? `<p class="muted">${escapeHtml(m.cardPagePhoneWhy())}</p><div class="buttons"><button type="button" class="default" data-act="phone">${escapeHtml(m.cardPagePhoneSend())}</button></div>`
      : "";
  const questions = pressable.length === actions.length ? askedOf(card.body) : [];
  const form = buttons
    ? `<form data-send="press"><input type="hidden" name="${FIELD.version}" value="${attr(version)}">` +
      `${questions.map(questionMarkup).join("")}` +
      (questions.length > 0 || actions.length > 0
        ? `<label>${escapeHtml(m.clientAnswerWords())}<textarea name="${FIELD.words}" rows="2"></textarea></label>`
        : "") +
      `<div class="buttons">${buttons}</div></form>`
    : "";
  const note =
    actions.length === 0 && card.noteDone
      ? `<div class="buttons"><button type="button" data-act="note-done">${escapeHtml(card.noteDone.label)}</button></div>`
      : "";
  return sectionShell(
    card.id,
    stamp,
    version,
    card.title,
    `${noticeMarkup(notice)}${statusLines()}${frameMarkup(card.title, body, style)}` +
      `${riskMarkup(card.risk)}${stepsMarkup(card.requiredActions)}${filesMarkup(card.files)}` +
      `${phone}${form}${note}${messagesMarkup(messages)}${replyForm()}`,
  );
}

export function closedSection(input: {
  past: PastCard;
  body: string;
  style: string;
  notice?: SectionNotice;
}): string {
  const { past, body, style, notice } = input;
  const how = past.ending.label
    ? m.cardPageClosedChose({ label: past.ending.label })
    : m.cardPageClosedOther();
  return sectionShell(
    past.id,
    "closed",
    "",
    past.title,
    // i18n-exempt: markup, its words come from the catalog
    `${noticeMarkup(notice)}<p class="notice">${escapeHtml(how)}</p>${statusLines()}` +
      `<details><summary>${escapeHtml(past.title)}</summary>${frameMarkup(past.title, body, style)}</details>` +
      `${riskMarkup(past.risk)}${filesMarkup(past.files)}${messagesMarkup(past.messages)}`,
  );
}

/** A card that is open but not on the stage, such as one put off. */
export function waitingSection(cardId: string, title: string): string {
  return sectionShell(
    cardId,
    "waiting",
    "",
    title,
    `<p class="muted">${escapeHtml(m.cardPageWaiting())}</p>${statusLines()}`,
  );
}
