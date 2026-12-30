import { createHash } from "node:crypto";
import { cardBodyMarkup, escapeHtml } from "@shared/cardBodyMarkup";
import { cardVersion } from "@shared/cardButtonWords";
import { CARD_PICTURE_HOST, parseCardPictureFileName } from "@shared/cardPictures";
import type { QuestionReading } from "@shared/cardQuestions";
import type { CardAction } from "@shared/cards";
import { APP_FRAME_SCHEME } from "@shared/csp";
import { currentLanguage } from "@shared/i18n/current";
import { textDirection } from "@shared/i18n/languages";
import * as m from "@shared/i18n/messages.generated";
import { DEFAULT_TRADEOFF_CHART } from "@shared/tradeoffChartStyle";
import { versionOf } from "./connectorCardViews";
import type { Card } from "./connectorTools";
import { consentKindsOf, windowOnlyReason } from "./grants";
import { askedOf } from "./windowAnswers";

/**
 * A client's answer page documents (docs/connector.md, "A client's answer
 * page"): plain markup built from the cards the client's own reads returned.
 * The page runs one script of its own, fixed text pinned by its hash, that
 * sizes each card's frame; the card's body draws in a frame that runs nothing
 * and fetches only its own pictures, so a body the crew wrote can draw and do
 * no more. Every address is relative to the page's own path (`/a/<key>/`), so
 * the page reads the same behind any proxy.
 */

/** A form field's name, so a card's own question named like a control of the page cannot collide with it. */
export const FIELD = {
  answer: "q:",
  written: "w:",
  version: "version",
  button: "button",
  words: "words",
} as const;

/** Fixed text, so the page's policy can name its hash and nothing else may run. */
// i18n-exempt: page script, read by a browser
const SIZE_SCRIPT = `for (const frame of document.querySelectorAll("iframe.card-body")) {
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

const SCRIPT_HASH = createHash("sha256").update(SIZE_SCRIPT).digest("base64");

/**
 * The page's policy: no network but its own pictures and its own form, a frame
 * only for the card bodies it writes, and the one script above.
 */
// i18n-exempt: a policy, not words
export const ANSWER_PAGE_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-src about:; " +
  `form-action 'self'; base-uri 'none'; frame-ancestors 'none'; script-src 'sha256-${SCRIPT_HASH}'`;

/**
 * A card body's frame: its pictures are the page's own and nothing else loads.
 * Its fields, option rows and buttons are hidden, since the page draws the
 * card's typed questions and buttons itself where they can be pressed, and a
 * copy here would look pressable and send nothing; the page draws a question's own words beside its field.
 */
// i18n-exempt: a policy, not words
const BODY_CSP = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'";
// i18n-exempt: a stylesheet, not words
const BODY_STYLE = `
:is(input, select, textarea, button, [role="button"]), label:is(:has(input, select, textarea), [for]) { display: none !important; }
fieldset:has(input, select, textarea) { border: 0 !important; padding: 0 !important; margin: 0 !important; }
fieldset:has(input, select, textarea) > legend { display: none !important; }
img { max-height: none; }
`;

const FRAME_ADDRESS = new RegExp(`${APP_FRAME_SCHEME}://[^"'\\s)<>]*`, "gi");
const PICTURE_PREFIX = `${APP_FRAME_SCHEME}://${CARD_PICTURE_HOST}/`;

/**
 * The body with each picture it names pointed at the page's own picture
 * address, and every other address of the app's frame scheme (recordings,
 * typefaces, logs) emptied, since a page outside the app cannot reach them.
 * The frame is a document of the page, so `../p/` is the page's `p/`.
 */
export function withPagePictures(body: string, cardId: string): string {
  return body.replace(FRAME_ADDRESS, (address) => {
    if (!address.startsWith(PICTURE_PREFIX)) return "";
    const name = address.slice(PICTURE_PREFIX.length);
    return parseCardPictureFileName(name)
      ? `../p/${encodeURIComponent(cardId)}/${encodeURIComponent(name)}`
      : "";
  });
}

/** The picture names a body points at, which the page serves under that card and no other. */
export function pictureNamesOf(body: string): string[] {
  const names: string[] = [];
  for (const address of body.match(FRAME_ADDRESS) ?? []) {
    if (!address.startsWith(PICTURE_PREFIX)) continue;
    const name = address.slice(PICTURE_PREFIX.length);
    if (parseCardPictureFileName(name)) names.push(name);
  }
  return names;
}

/** What the page tells the client about a press that did not go through. */
export type Notice = "changed" | "failed" | "owner-only";

const NOTICE_WORDS: Record<Notice, () => string> = {
  changed: () => m.clientAnswerChanged(),
  failed: () => m.clientAnswerFailed(),
  "owner-only": () => m.clientAnswerOwnerOnly(),
};

const href = (id: string): string => `c/${encodeURIComponent(id)}`;

function shell(options: { title: string; style: string; main: string; script?: boolean }): string {
  const language = currentLanguage();
  const style = `${options.style}
body{margin:0;padding:2rem 1rem;background:var(--bg-0);color:var(--fg-1)}
main{max-width:52rem;margin:0 auto}
a{color:var(--accent)}
.card{margin:1rem 0;padding:1rem;border:1px solid var(--line-1);border-radius:8px;background:var(--bg-1)}
iframe.card-body{width:100%;min-height:6rem;border:0;display:block}
.muted{color:var(--fg-3)}
.notice{margin:1rem 0;padding:.75rem 1rem;border:1px solid var(--line-1);border-radius:8px;background:var(--bg-2)}
fieldset{margin:1rem 0;padding:.75rem 1rem;border:1px solid var(--line-1);border-radius:8px}
legend{font-weight:600;color:var(--fg-1)}
label{display:block;margin:.25rem 0}
textarea,input[type=text]{width:100%;box-sizing:border-box;padding:.5rem;font:inherit;color:var(--fg-1);background:var(--bg-0);border:1px solid var(--line-1);border-radius:6px}
.buttons{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:1rem}
button{padding:.5rem 1rem;font:inherit;color:var(--fg-1);background:var(--bg-2);border:1px solid var(--line-1);border-radius:6px;cursor:pointer}
button.default{border-color:var(--accent);color:var(--accent)}
button[disabled]{opacity:.5;cursor:not-allowed}`;
  return (
    `<!doctype html><html lang="${escapeHtml(language)}" dir="${textDirection(language)}"><head>` +
    `<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<meta name="robots" content="noindex"><title>${escapeHtml(options.title)}</title>` +
    `<style>${style}</style></head><body><main>${options.main}</main>` +
    `${options.script ? `<script>${SIZE_SCRIPT}</script>` : ""}</body></html>\n`
  );
}

/** The front page: the client's open cards, newest first as the reads give them. */
export function indexPage(cards: readonly Card[], style: string): string {
  const title = m.clientAnswerTitle();
  const list = cards.length
    ? `<ul>${cards.map((card) => `<li><a href="${href(card.id)}">${escapeHtml(card.title)}</a></li>`).join("")}</ul>`
    : `<p>${escapeHtml(m.clientAnswerEmpty())}</p>`;
  return shell({ title, style, main: `<h1>${escapeHtml(title)}</h1>${list}` });
}

function frameDocument(card: Card, style: string): string {
  const html = cardBodyMarkup(
    withPagePictures(card.body, card.id),
    [],
    DEFAULT_TRADEOFF_CHART,
  ).html;
  return (
    `<!doctype html><html lang="${escapeHtml(currentLanguage())}" dir="${textDirection(currentLanguage())}"><head>` +
    `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${BODY_CSP}">` +
    `<base target="_blank"><style>${style}\n${BODY_STYLE}</style></head><body>${html}</body></html>`
  );
}

function questionMarkup(question: QuestionReading): string {
  const name = escapeHtml(`${FIELD.answer}${question.name}`);
  const required = question.required
    ? ` <span class="muted">${escapeHtml(m.clientAnswerRequired())}</span>`
    : "";
  const inputs: string[] = [];
  if (question.options.length > 0) {
    const type = question.multiple ? "checkbox" : "radio";
    for (const option of question.options) {
      const checked = option.picked || question.prefilled.includes(option.value) ? " checked" : "";
      inputs.push(
        `<label><input type="${type}" name="${name}" value="${escapeHtml(option.value)}"${checked}> ${escapeHtml(option.label || option.value)}</label>`,
      );
    }
  } else if (!question.writeIn) {
    const prefilled = escapeHtml(question.prefilled[0] ?? "");
    inputs.push(
      question.kind === "textarea"
        ? `<textarea name="${name}" rows="3">${prefilled}</textarea>`
        : `<input type="text" name="${name}" value="${prefilled}">`,
    );
  }
  if (question.writeIn)
    inputs.push(
      `<label>${escapeHtml(m.clientAnswerSomethingElse())} <input type="text" name="${escapeHtml(`${FIELD.written}${question.name}`)}"></label>`,
    );
  return `<fieldset><legend>${escapeHtml(question.prompt || question.name)}${required}</legend>${inputs.join("")}</fieldset>`;
}

/**
 * The form's first button, the one a browser presses for Enter in a field or on
 * an option. It submits to a dialog and the page has none, which sends nothing.
 * Two simpler buttons would be passed over for the card's first choice: a
 * disabled one, by Chromium for Enter on an option, and one that is not drawn
 * (`hidden`), by Safari before 16.4. So this one is drawn, invisibly.
 */
const ENTER_SENDS_NOTHING =
  '<button type="submit" formmethod="dialog" style="position:absolute;visibility:hidden"></button>';

/**
 * One card: its body in the frame, then a form of its typed questions and
 * buttons. A button that needs a person at the computer, or one whose effect asks
 * for consent, is drawn disabled. A consent button the page cannot tell from
 * the card alone (an allows-marked yes, a validation request's or a step
 * card's buttons) is drawn pressable and ends in the owner-only refusal.
 * A card with no pressable button draws no questions or words field, which
 * nothing could send; its disabled buttons stay visible.
 */
export function cardPage(options: { card: Card; style: string; notice?: Notice }): string {
  const { card, style, notice } = options;
  const version = cardVersion(card);
  let pressable = false;
  const buttons = (card.actions ?? [])
    .map((action) => {
      // A client holds no consent, so a button that asks for one is drawn like one that needs a person at the computer.
      const asked = action as Pick<CardAction, "effect" | "danger" | "variant">;
      const disabled =
        windowOnlyReason(asked) !== undefined ||
        consentKindsOf(asked, { allowsMarked: false, validationRow: false, stepCard: false })
          .length > 0
          ? " disabled"
          : "";
      if (!disabled) pressable = true;
      const marked = action.default ? ' class="default"' : "";
      return `<button type="submit" name="${FIELD.button}" value="${escapeHtml(action.id)}"${marked}${disabled}>${escapeHtml(action.label)}</button>`;
    })
    .join("");
  const form = !buttons
    ? ""
    : !pressable
      ? `<div class="buttons">${buttons}</div>`
      : `<form method="post" action="">${ENTER_SENDS_NOTHING}<h2>${escapeHtml(m.clientAnswerYours())}</h2>` +
        `<input type="hidden" name="${FIELD.version}" value="${escapeHtml(version)}">` +
        `${askedOf(card.body).map(questionMarkup).join("")}` +
        `<label>${escapeHtml(m.clientAnswerWords())}<textarea name="${FIELD.words}" rows="3"></textarea></label>` +
        `<div class="buttons">${buttons}</div></form>`;
  const main =
    `<p><a href="../">${escapeHtml(m.clientAnswerAll())}</a></p><h1>${escapeHtml(card.title)}</h1>` +
    `${notice ? `<p class="notice" role="alert">${escapeHtml(NOTICE_WORDS[notice]())}</p>` : ""}` +
    `<div class="card"><iframe class="card-body" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" ` +
    // i18n-exempt: markup, not words
    `title="${escapeHtml(card.title)}" srcdoc="${escapeHtml(frameDocument(card, style))}"></iframe></div>${form}`;
  return shell({ title: card.title, style, main, script: true });
}

/** After a press that went through. */
export function sentPage(choice: string, style: string): string {
  return shell({
    title: m.clientAnswerTitle(),
    style,
    main: `<p class="notice" role="status">${escapeHtml(m.clientAnswerSent({ choice }))}</p><p><a href="../">${escapeHtml(m.clientAnswerAll())}</a></p>`,
  });
}

/** The one answer to anything that is not the client's: no hint which part was wrong. */
export function notFoundPage(): string {
  return shell({
    title: m.clientAnswerNotFound(),
    style: "",
    main: `<h1>${escapeHtml(m.clientAnswerNotFound())}</h1>`,
  });
}
