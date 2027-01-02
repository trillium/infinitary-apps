import { channelIn, type Spelling } from "@shared/codeNames";
import { type CardComputerState, type CardTerminal, pickComputer } from "@shared/fork_cardCommands";
import * as m from "@shared/i18n/messages.generated";
import { said, saidMark } from "@shared/i18n/said";
import { TERMINAL_STEP_OP, terminalStepPressSchema } from "@shared/terminalStep";
import { contractChange } from "./contractChanges";
import { type JournalEntry, pushFrameIn } from "./journal";

/** A step that runs in the captain's terminal (`terminal-step.md`). */
export const TERMINAL_STEP = contractChange("terminal-step");

/** Run on a computer from any window (`card-commands-anywhere.md`). */
export const CARD_COMMANDS_ANYWHERE = contractChange("card-commands-anywhere");

/**
 * What a window that lists `card-commands-anywhere` reads while the switch is on:
 * the computers as the home holds them now. Such a window sees Run on, then the
 * computer, wherever it stands.
 */
export type AnywhereReads = {
  states: (computerId: string) => CardComputerState | undefined;
  terminal: (computerId: string) => CardTerminal;
};

/**
 * What a window reads of a terminal step: whether it lists the change, and
 * the computers it stands in front of (the home's own window and a view on
 * the same Mac stand in front of the home; a paired window, of its own
 * computer). Run in Terminal shows only where it would open.
 */
export type TerminalStepReads = {
  reads: boolean;
  here: readonly string[];
  anywhere?: AnywhereReads;
};

// A step's `terminal` and a captain action's `ran` and `opened` are objects, and JSON.stringify writes no spaces.
const MARKS = [TERMINAL_STEP_OP, '"terminal":{', '"ran":{', '"opened":{'];

/** Whether a serialized frame may hold anything this window reads differently. */
export function carriesTerminalStep(text: string): boolean {
  return MARKS.some((mark) => text.includes(mark));
}

function shownHere(action: { effect?: { arg?: unknown } }, reads: TerminalStepReads): boolean {
  if (!reads.reads) return false;
  let press: unknown;
  try {
    press = JSON.parse(String(action.effect?.arg ?? ""));
  } catch {
    return false;
  }
  const parsed = terminalStepPressSchema.safeParse(press);
  if (!parsed.success) return false;
  return !!reads.anywhere || parsed.data.on.some((id) => reads.here.includes(id));
}

const WHERE_KEY = "cardRequiredActionTerminalWhere";
const WHERE_LINE = /<p([^>]*?) data-inf-said="([^"]*)">[^<]*<\/p>/g;

/**
 * The step card's body as a window that reads Run on sees it: the line that
 * promised a second chance at Return says the command runs at once, in the
 * terminal picked for the one computer the button names, since the press is
 * the yes. `computer` is that computer and its terminal.
 */
function runsAtOnce(body: string, computer: { name: string; terminal: CardTerminal }): string {
  return body.replace(WHERE_LINE, (line, attributes: string, mark: string) => {
    let fact: { m?: string };
    try {
      fact = JSON.parse(
        mark
          .replace(/&quot;/g, '"')
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&amp;/g, "&"),
      );
    } catch {
      return line;
    }
    if (fact.m !== WHERE_KEY) return line;
    const words =
      computer.terminal === "system"
        ? said("cardRequiredActionTerminalWhereAtOnceSystem", { computer: computer.name })
        : computer.terminal === "iterm"
          ? said("cardRequiredActionTerminalWhereAtOnceIterm", { computer: computer.name })
          : // i18n-exempt: terminal program names, the same in every language
            said("cardRequiredActionTerminalWhereAtOnce", {
              terminal: computer.terminal === "herdr" ? "Herdr" : "WezTerm",
              computer: computer.name,
            });
    return saidMark(words, "p", attributes.trim());
  });
}

/** The computer a step's run action presses on, as this window reads it, with the terminal picked there. */
function pressedComputer(
  action: unknown,
  reads: TerminalStepReads,
): { name: string; terminal: CardTerminal } | undefined {
  if (!reads.anywhere) return undefined;
  let on: string[];
  try {
    on = terminalStepPressSchema.parse(
      JSON.parse(String((action as { effect?: { arg?: unknown } }).effect?.arg)),
    ).on;
  } catch {
    return undefined;
  }
  const picked = pickComputer(on, reads.here, reads.anywhere.states);
  return picked && { name: picked.name, terminal: reads.anywhere.terminal(picked.id) };
}

/** The step's button as a window that reads Run on sees it: named for the computer it would run on. */
function runOnLabel(item: Record<string, unknown>, reads: TerminalStepReads): unknown {
  if (!reads.anywhere) return item;
  let on: string[];
  try {
    on = terminalStepPressSchema.parse(
      JSON.parse(String((item.effect as { arg?: unknown }).arg)),
    ).on;
  } catch {
    return item;
  }
  const computer = pickComputer(on, reads.here, reads.anywhere.states);
  return computer
    ? { ...item, label: m.cardRequiredActionTerminalRunOn({ computer: computer.name }) }
    : item;
}

/**
 * `value` as this window reads it: Run in Terminal only where it would open,
 * and for a window from before the change, each terminal step as a step the
 * captain confirms by hand, its command the last instruction. A part with
 * nothing to change comes back as the same object, so a reply without a
 * terminal step costs one walk and no copy.
 */
export function terminalStepFor(value: unknown, reads: TerminalStepReads): unknown {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    let changed = false;
    const kept: unknown[] = [];
    for (const item of value) {
      if (
        item &&
        typeof item === "object" &&
        (item as { effect?: { op?: unknown } }).effect?.op === TERMINAL_STEP_OP &&
        !shownHere(item as { effect?: { arg?: unknown } }, reads)
      ) {
        changed = true;
        continue;
      }
      let next = terminalStepFor(item, reads);
      if (
        reads.anywhere &&
        item &&
        typeof item === "object" &&
        (item as { effect?: { op?: unknown } }).effect?.op === TERMINAL_STEP_OP
      )
        next = runOnLabel(next as Record<string, unknown>, reads);
      if (next !== item) changed = true;
      kept.push(next);
    }
    return changed ? kept : value;
  }
  if (!value || typeof value !== "object") return value;
  let object = value as Record<string, unknown>;
  if (reads.anywhere && typeof object.body === "string" && object.body.includes(WHERE_KEY)) {
    const step = Array.isArray(object.actions)
      ? object.actions.find(
          (action) => (action as { effect?: { op?: unknown } })?.effect?.op === TERMINAL_STEP_OP,
        )
      : undefined;
    const computer = step && pressedComputer(step, reads);
    if (computer) object = { ...object, body: runsAtOnce(object.body, computer) };
  }
  for (const [key, inner] of Object.entries(object)) {
    const next = terminalStepFor(inner, reads);
    if (next !== inner) object = { ...object, [key]: next };
  }
  if (reads.reads) return object;
  const completion = object.completion as { kind?: unknown } | undefined;
  if (
    object.terminal &&
    typeof object.terminal === "object" &&
    Array.isArray(object.instructions)
  ) {
    const { terminal, ...rest } = object;
    const command = (terminal as { command?: unknown }).command;
    return {
      ...rest,
      instructions:
        typeof command === "string"
          ? [...(rest.instructions as unknown[]), command]
          : rest.instructions,
      ...(completion?.kind === "terminal"
        ? { completion: { kind: "manual", label: m.cardRequiredActionTerminalIRanIt() } }
        : {}),
    };
  }
  if (Array.isArray(object.requirements) && ("ran" in object || "opened" in object)) {
    const { ran: _ran, opened: _opened, ...rest } = object;
    return rest;
  }
  return object;
}

/**
 * Reads that rewrite every frame alike. A window from before the change
 * reads every step by hand wherever it stands; a current window's frame
 * turns only on the computers it stands in front of, in any order.
 */
function readsKey(reads: TerminalStepReads): string {
  return reads.reads
    ? `${reads.anywhere ? "anywhere " : ""}${JSON.stringify([...reads.here].sort())}`
    : "";
}

/** A frame parsed from its text with its terminal steps as this window reads them. */
function parsedFor(text: string, reads: TerminalStepReads): { text: string; unchanged: boolean } {
  const frame = JSON.parse(text);
  const payload = terminalStepFor(frame.payload, reads);
  // The text is JSON.stringify's own, so writing the same payload again gives the same bytes.
  if (payload === frame.payload) return { text, unchanged: true };
  return { text: JSON.stringify({ ...frame, payload }), unchanged: false };
}

/** Per kept push, the reads whose rewrite left its payload as it was, so a later catch-up skips the parse. */
const unchangedReads = new WeakMap<JournalEntry, Set<string>>();

/**
 * One numbered push's frames with their terminal steps as each window reads
 * them. A whole board can run to tens of megabytes, so parsing and writing
 * it again for every window would stall the home: a window whose frame
 * `cardPushFor` left as the journal wrote it is rewritten from `held`, the
 * payload object the push was recorded from and its Activity stamp
 * (`feed-push-stamp.md`), once per distinct set of
 * reads, and gets the journal's own text when that rewrite changes nothing.
 * Without `held`, as in catch-up, such a frame is parsed once per window,
 * unless a window with the same reads already found nothing to change. A
 * frame `cardPushFor` rewrote for one window is still parsed for that window.
 */
export function terminalStepFrames(
  entry: JournalEntry,
  held?: { payload: unknown; changesFeed?: true },
): (text: string, spelling: Spelling, reads: TerminalStepReads) => string {
  const kept = unchangedReads.get(entry) ?? new Set<string>();
  unchangedReads.set(entry, kept);
  const plain = new Map<Spelling, { text: string; marked: boolean }>();
  const walked = new Map<string, unknown>();
  const written = new Map<string, string>();
  return (text, spelling, reads) => {
    let journal = plain.get(spelling);
    if (!journal) {
      const spelled = pushFrameIn(entry, spelling);
      journal = { text: spelled, marked: carriesTerminalStep(spelled) };
      plain.set(spelling, journal);
    }
    if (text !== journal.text)
      return carriesTerminalStep(text) ? parsedFor(text, reads).text : text;
    if (!journal.marked) return text;
    const key = readsKey(reads);
    if (kept.has(key)) return text;
    const writtenKey = `${spelling} ${key}`;
    const done = written.get(writtenKey);
    if (done !== undefined) return done;
    const channel = channelIn(entry.channel, spelling);
    const head = `{"t":"push","seq":${entry.seq},"channel":${JSON.stringify(channel)},"payload":`;
    let read: string;
    if (held && text.startsWith(head)) {
      if (!walked.has(key)) walked.set(key, terminalStepFor(held.payload, reads));
      const payload = walked.get(key);
      if (payload === held.payload) {
        kept.add(key);
        return text;
      }
      read = JSON.stringify({
        t: "push",
        seq: entry.seq,
        channel,
        payload,
        ...(held.changesFeed ? { changesFeed: true } : {}),
      });
    } else {
      const parsed = parsedFor(text, reads);
      if (parsed.unchanged) {
        kept.add(key);
        return text;
      }
      read = parsed.text;
    }
    written.set(writtenKey, read);
    return read;
  };
}
