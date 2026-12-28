import { setCurrentLanguage } from "@shared/i18n/current";
import { formatNumber } from "@shared/i18n/format";
import { textDirection } from "@shared/i18n/languages";
import { loadLanguage } from "@shared/i18n/load";
import * as m from "@shared/i18n/messages.generated";
import { afterSend, begin, type Dialogue, hear, promptOf, type Turn } from "../shared/dialogue";
import { catalogWords, heardOf, type SpokenWords } from "../shared/spoken";
import type {
  ListenAct,
  ListenBridge,
  ListenCard,
  ListenContact,
  ListenState,
  ListenTheme,
} from "../shared/view";
import { drawFigures, paintFigures } from "./figureFrame";
import { Speaker } from "./speaker";
import "./listen.css";

/**
 * Infinitary Listen's window (docs/listen.md): one card at a time, its
 * figures on screen and the rest spoken. The captain answers in the one
 * field, which their dictation types into; Enter sends what it holds.
 */

declare global {
  interface Window {
    listen: ListenBridge;
  }
}

const bridge = window.listen;

const element = <T extends HTMLElement>(selector: string): T => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Listen's page has no ${selector}`);
  return found;
};

const position = element<HTMLElement>("[data-listen-position]");
const title = element<HTMLElement>("[data-listen-title]");
const status = element<HTMLElement>("[data-listen-status]");
// The frame and the field's label are made here, so the page holds no words before the catalog's.
const frame = document.createElement("iframe");
frame.tabIndex = -1;
frame.hidden = true;
const figures = element<HTMLElement>("[data-listen-figures]");
figures.prepend(frame);
const empty = element<HTMLElement>("[data-listen-empty]");
const form = element<HTMLFormElement>("[data-listen-form]");
const field = element<HTMLInputElement>("[data-listen-said]");
const fieldLabel = document.createElement("label");
fieldLabel.className = "listen-say-label";
fieldLabel.htmlFor = field.id;
field.before(fieldLabel);
const speaker = new Speaker(element<HTMLOListElement>("[data-listen-transcript]"));

let language = "";
let theme: ListenTheme = "dark";
let words: SpokenWords | undefined;
let contact: ListenContact = "waiting";
let cards: ListenCard[] = [];
/** The card open now, by id, and where it sat in the stack. */
let shown: { id: string; at: number } | undefined;
let dialogue: Dialogue | undefined;
/** Cards already announced or opened, so a new arrival is announced once. */
const known = new Set<string>();
/** Cards Listen pressed, which leave at once whatever the next snapshot says. */
const sent = new Set<string>();
/** Counts each opening, so a slow answer for an earlier card is dropped. */
let opening = 0;
/** The card whose press is on its way: its leaving is the press's, not another window's. */
let pressing: string | undefined;

async function speak(tag: string): Promise<void> {
  if (tag === language) return;
  await loadLanguage(tag);
  setCurrentLanguage(tag);
  language = tag;
  document.documentElement.lang = tag;
  document.documentElement.dir = textDirection(tag);
  speaker.speakIn(tag);
  words = catalogWords();
  document.title = m.listenTitle();
  field.placeholder = m.listenFieldHint();
  fieldLabel.textContent = m.listenFieldLabel();
  frame.title = m.listenFiguresLabel();
  empty.textContent = m.listenNoFigures();
}

function look(next: ListenTheme): void {
  theme = next;
  document.documentElement.dataset.theme = next;
  paintFigures(frame, next);
}

function drawStatus(): void {
  const line =
    contact === "lost"
      ? m.listenLost()
      : contact === "waiting"
        ? m.listenWaiting()
        : cards.length === 0
          ? m.listenNoCards()
          : "";
  status.textContent = line;
  status.hidden = line === "";
}

function drawPosition(): void {
  const at = shown ? cards.findIndex((one) => one.id === shown?.id) : -1;
  position.textContent =
    at >= 0
      ? m.listenPosition({ position: formatNumber(at + 1), count: formatNumber(cards.length) })
      : "";
}

function clearCard(): void {
  shown = undefined;
  dialogue = undefined;
  title.textContent = "";
  frame.hidden = true;
  delete frame.dataset.frameDrawn;
  frame.srcdoc = "";
  empty.hidden = true;
  drawPosition();
}

/** Opens the card at `at`: its title at once, its figures and points as they come. */
function open(at: number, lead: string[] = []): void {
  const card = cards[at];
  opening += 1;
  const run = opening;
  if (!card) {
    clearCard();
    speaker.say([...lead, m.listenNoCards()]);
    return;
  }
  shown = { id: card.id, at };
  known.add(card.id);
  figures.scrollTop = 0;
  dialogue = begin(card);
  title.textContent = card.title;
  drawPosition();
  frame.hidden = true;
  delete frame.dataset.frameDrawn;
  empty.hidden = true;
  speaker.say([
    ...lead,
    m.listenSaysCard({
      position: formatNumber(at + 1),
      count: formatNumber(cards.length),
      title: card.title,
    }),
  ]);
  void bridge.figures(card.id).then((figures) => {
    if (run !== opening) return;
    if (figures.count === 0) {
      empty.hidden = false;
      return;
    }
    drawFigures(frame, figures.html, language, textDirection(language), theme);
    frame.hidden = false;
  });
  void bridge.points(card.id).then((points) => {
    if (run !== opening || !dialogue) return;
    speaker.add([...points.points, ...promptOf(dialogue)]);
  });
}

function move(way: "next" | "back"): void {
  const at = shown?.at ?? -1;
  if (way === "next") {
    if (at + 1 < cards.length) open(at + 1);
    else speaker.say([m.listenSaysLast()]);
  } else if (at > 0) open(at - 1);
  else speaker.say([m.listenSaysFirst()]);
}

async function press(act: ListenAct): Promise<void> {
  pressing = act.cardId;
  const result = await bridge.act(act).finally(() => {
    pressing = undefined;
  });
  if (!dialogue || dialogue.card.id !== act.cardId) return;
  const turn = afterSend(dialogue, result);
  if (!("ok" in result)) {
    apply(turn);
    return;
  }
  sent.add(act.cardId);
  const at = shown?.at ?? 0;
  cards = cards.filter((one) => one.id !== act.cardId);
  open(Math.min(at, cards.length - 1), turn.say);
}

/** Brings the next or the previous stretch of a card's figures into view, keeping a little of the last. */
function scroll(way: "down" | "up"): void {
  const by = Math.round(figures.clientHeight * 0.8);
  figures.scrollBy({ top: way === "down" ? by : -by });
}

function apply(turn: Turn): void {
  dialogue = turn.dialogue;
  if (turn.stop) speaker.stop();
  if (turn.scroll) scroll(turn.scroll);
  if (turn.say.length > 0) speaker.say(turn.say);
  if (turn.again && shown) open(shown.at);
  if (turn.move) move(turn.move);
  if (turn.send) void press(turn.send);
}

function heard(text: string): void {
  if (!text.trim() || !words) return;
  if (dialogue) {
    apply(hear(dialogue, text, words));
    return;
  }
  // With no card open only the stopping and moving words mean anything.
  const said = heardOf(text, [], words);
  if (said.kind !== "command") return;
  if (said.command === "stop") speaker.stop();
  else if (cards.length > 0) open(0);
  else speaker.say([m.listenNoCards()]);
}

function take(state: ListenState): void {
  contact = state.contact;
  const was = shown;
  cards = state.cards.filter((one) => !sent.has(one.id));
  for (const id of [...sent]) if (!state.cards.some((one) => one.id === id)) sent.delete(id);
  drawStatus();
  if (!was) {
    if (cards.length > 0) open(0);
    else drawPosition();
    for (const card of cards) known.add(card.id);
    return;
  }
  const now = cards.findIndex((one) => one.id === was.id);
  if (now < 0 && was.id === pressing) {
    // The press answers for it: press() moves on once the first mate says how it went.
  } else if (now < 0) {
    // Answered in another window, or ended by its author.
    open(Math.min(was.at, cards.length - 1), [m.listenSaysGone()]);
  } else {
    shown = { id: was.id, at: now };
    const card = cards[now];
    // A revised card starts its exchange over, so no answer reaches a question it no longer asks.
    if (card && dialogue && JSON.stringify(card) !== JSON.stringify(dialogue.card))
      open(now, [m.listenSaysChanged()]);
  }
  const fresh = cards.filter((one) => !known.has(one.id));
  for (const card of fresh) known.add(card.id);
  if (fresh.length > 0) speaker.add(fresh.map((one) => m.listenSaysNew({ title: one.title })));
  drawPosition();
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = field.value;
  field.value = "";
  heard(text);
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    speaker.stop();
  } else if (event.key === "PageDown") {
    event.preventDefault();
    move("next");
  } else if (event.key === "PageUp") {
    event.preventDefault();
    move("back");
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    scroll(event.key === "ArrowDown" ? "down" : "up");
  }
});

// The field keeps the keyboard, so dictation always types into it.
window.addEventListener("focus", () => field.focus());
field.addEventListener("blur", () => setTimeout(() => field.focus(), 0));

bridge.onState((state) => {
  look(state.theme);
  void speak(state.language).then(() => take(state));
});
void speak("en").then(() => {
  field.focus();
  bridge.ready();
});
