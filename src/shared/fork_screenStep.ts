import { z } from "zod";
import type { LockedCard } from "./fork_screenLock";

/**
 * A card's screen step (docs/card-authoring.md, "A card for the captain's
 * screen"): the next thing a card needs from the captain is their hands on a
 * screen, such as a sign-in, a code, a privacy switch or a Secrets tick.
 * The card names where it happens, what kind of step it is, what to open
 * there and why only the captain can do it. The window shows it as a tag in
 * the card's head and pages through the marked cards one at a time (`Screen
 * steps`, docs/keyboard.md); the connector filters on it (docs/connector.md).
 *
 * The host sets it itself from typed facts (`hostScreenStep`); an author
 * declares it only on a card the host cannot read it from.
 */

/** What a screen step asks of the captain, in the order a refusal lists them. */
export const SCREEN_STEP_KINDS = [
  "sign-in",
  "code",
  "password",
  "privacy-switch",
  "secrets",
  "terminal",
  "by-hand",
  "look",
] as const;
export type ScreenStepKind = (typeof SCREEN_STEP_KINDS)[number];

/**
 * Whether a step needs real mouse or keyboard input on its screen, the
 * captain's or an agent's (`pointer`), or runs where no other task's input
 * reaches it (`none`): Infinitary's own actions, the task browser, or
 * Interceptor reading or filling a page without clicking or typing. Only a
 * `pointer` step takes its screen's lock (`fork_screenLock.ts`).
 */
export const SCREEN_STEP_INPUTS = ["pointer", "none"] as const;
export type ScreenStepInput = (typeof SCREEN_STEP_INPUTS)[number];

/** Where a step happens besides a computer's own name. */
// i18n-exempt: the stored value of a place, matched in code; the window words it from the catalog
export const SCREEN_STEP_TASK_BROWSER = "task browser";
export const SCREEN_STEP_PHONE = "phone";

export const SCREEN_STEP_WHERE_MAX = 64;
export const SCREEN_STEP_OPEN_MAX = 2_048;
export const SCREEN_STEP_WHY_MAX = 160;

/** The pane address of a Mac's System Settings, which only a Mac's window opens. */
const PANE_ADDRESS =
  /^x-apple\.systempreferences:com\.apple\.[A-Za-z0-9.-]+(?:\?[A-Za-z0-9_=&.-]*)?$/;

/**
 * Whether `value` is one System Settings pane's own address, such as
 * `x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone`.
 * The window opens it only on a Mac (`inf:app:open-external`), and no other
 * address of that scheme.
 */
export function isSystemSettingsPaneAddress(value: string): boolean {
  return PANE_ADDRESS.test(value);
}

/** What a step's `open` is: a page the window opens, a System Settings pane, or a command to run. */
export type ScreenStepOpen = "page" | "pane" | "command";

export function screenStepOpenKind(open: string): ScreenStepOpen {
  if (isSystemSettingsPaneAddress(open)) return "pane";
  try {
    const url = new URL(open);
    if (url.protocol === "https:" && !/\s/.test(open)) return "page";
  } catch {
    // Not an address: a command.
  }
  return "command";
}

/** A place as it is stored: the task browser and the phone in their one form whatever the author's case, any computer's name as written. */
export function canonicalPlace(where: string): string {
  const trimmed = where.trim();
  const lower = trimmed.toLowerCase();
  if (lower === SCREEN_STEP_TASK_BROWSER) return SCREEN_STEP_TASK_BROWSER;
  if (lower === SCREEN_STEP_PHONE) return SCREEN_STEP_PHONE;
  return trimmed;
}

export const screenStepSchema = z.strictObject({
  where: z.string().trim().min(1).max(SCREEN_STEP_WHERE_MAX),
  kind: z.enum(SCREEN_STEP_KINDS),
  /** Absent on a step kept before steps declared it, which takes no lock. */
  input: z.enum(SCREEN_STEP_INPUTS).optional(),
  open: z.string().trim().min(1).max(SCREEN_STEP_OPEN_MAX).optional(),
  whyOnlyYou: z
    .string()
    .trim()
    .min(1)
    .max(SCREEN_STEP_WHY_MAX)
    .regex(/^[^\r\n\u2028\u2029]+$/),
  /**
   * The card holding this step's screen while the lock holds it back
   * (`fork_screenLock.ts`). The first mate's computer sets it afresh on
   * every card it sends its windows, which hold such a card back; an
   * author's `screen_step` cannot carry it (`readScreenStep`).
   */
  waitsFor: z.string().min(1).optional(),
});
export type ScreenStep = z.infer<typeof screenStepSchema>;

/**
 * A step as an author writes it and the connector reads it: snake_case, as
 * every tool field is. A connector read adds `waits_for`, the card holding
 * the step's screen, while the screen lock holds it back (`fork_screenLock.ts`).
 */
export type ScreenStepWire = {
  where: string;
  kind: ScreenStepKind;
  input?: ScreenStepInput;
  open?: string;
  why_only_you: string;
  waits_for?: string;
};

/**
 * Whether the screen lock holds `card` off the stack: the first mate's
 * computer marked its step with the card holding its screen, which it does
 * only while Show screen steps is on.
 */
export function waitsForScreen(card: {
  screenStep?: Pick<ScreenStep, "waitsFor"> | undefined;
}): boolean {
  return card.screenStep?.waitsFor !== undefined;
}

export function screenStepWire(step: ScreenStep, waitsFor?: string): ScreenStepWire {
  return {
    where: step.where,
    kind: step.kind,
    ...(step.input ? { input: step.input } : {}),
    ...(step.open ? { open: step.open } : {}),
    why_only_you: step.whyOnlyYou,
    ...(waitsFor !== undefined ? { waits_for: waitsFor } : {}),
  };
}

const named = (values: readonly string[]) => values.join(", ");

/**
 * An author's `screen_step`, read as the card keeps it, or the refusal that
 * names what passes. Refuses a kind the list lacks, an input that is missing
 * or not in the list, `pointer` at the task browser, a blank part and a part
 * too long, each by its field.
 */
export function readScreenStep(
  raw: unknown,
): { ok: true; step: ScreenStep } | { ok: false; refusal: string } {
  const own = (field: string) => `screen_step.${field}`;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    return {
      ok: false,
      // i18n-exempt: a refusal served to the model stays English
      refusal: `screen_step takes an object with where, kind, input, why_only_you and optionally open, such as {"where": "task browser", "kind": "sign-in", "input": "none", "why_only_you": "Only you hold the password"}.`,
    };
  const fields = raw as Record<string, unknown>;
  const unknown = Object.keys(fields).filter(
    (field) => !["where", "kind", "input", "open", "why_only_you"].includes(field),
  );
  if (unknown.length > 0)
    return {
      ok: false,
      // i18n-exempt: a refusal served to the model stays English
      refusal: `${own(unknown[0] ?? "")} is not a field; the fields are where, kind, input, open and why_only_you.`,
    };
  if (
    typeof fields.kind !== "string" ||
    !(SCREEN_STEP_KINDS as readonly string[]).includes(fields.kind)
  )
    return {
      ok: false,
      // i18n-exempt: a refusal served to the model stays English
      refusal: `${own("kind")} is ${JSON.stringify(fields.kind ?? null)}, which is no kind of screen step; the kinds are ${named(SCREEN_STEP_KINDS)}.`,
    };
  if (
    typeof fields.input !== "string" ||
    !(SCREEN_STEP_INPUTS as readonly string[]).includes(fields.input)
  )
    return {
      ok: false,
      // i18n-exempt: a refusal served to the model stays English
      refusal: `${own("input")} is ${JSON.stringify(fields.input ?? null)}; say pointer when the step needs real mouse or keyboard input on that screen, the captain's or an agent's, or none when it runs through Infinitary's own actions, the task browser, or Interceptor without clicking or typing.`,
    };
  const where = typeof fields.where === "string" ? canonicalPlace(fields.where) : fields.where;
  if (fields.input === "pointer" && where === SCREEN_STEP_TASK_BROWSER)
    return {
      ok: false,
      // i18n-exempt: a refusal served to the model stays English
      refusal: `${own("input")} is pointer at the ${SCREEN_STEP_TASK_BROWSER}, which is the task's own page that no other task's input reaches; a step there takes none.`,
    };
  const parsed = screenStepSchema.safeParse({
    where,
    kind: fields.kind,
    input: fields.input,
    ...(fields.open === undefined ? {} : { open: fields.open }),
    whyOnlyYou: fields.why_only_you,
  });
  if (parsed.success) return { ok: true, step: parsed.data };
  const issue = parsed.error.issues[0];
  const field =
    issue?.path[0] === "whyOnlyYou" ? "why_only_you" : String(issue?.path[0] ?? "where");
  const limits: Record<string, string> = {
    // i18n-exempt: a refusal served to the model stays English
    where: `a computer's name, ${SCREEN_STEP_PHONE} or ${SCREEN_STEP_TASK_BROWSER}, at most ${SCREEN_STEP_WHERE_MAX} characters`,
    // i18n-exempt: a refusal served to the model stays English
    open: `a page address, a System Settings pane address or a command, at most ${SCREEN_STEP_OPEN_MAX} characters`,
    // i18n-exempt: a refusal served to the model stays English
    why_only_you: `one line saying why only the captain can do it, at most ${SCREEN_STEP_WHY_MAX} characters`,
  };
  return {
    ok: false,
    // i18n-exempt: a refusal served to the model stays English
    refusal: `${own(field)} needs ${limits[field] ?? "a value"}.`,
  };
}

/** The facts a card holds that mark it as a screen step on their own. */
export type ScreenStepFacts = {
  id: string;
  /** The card's live attachment, when it asks the captain to take the task's browser over. */
  browserHandoff?: { site?: string; signIn?: boolean; reason?: string } | undefined;
  requiredActions?:
    | readonly {
        whyOnlyYou?: string | undefined;
        site?: string | undefined;
        terminal?: { command: string; on: readonly string[] } | undefined;
      }[]
    | undefined;
};

/** The id prefixes of the app's own Secrets cards: a secret to keep, and secrets to bring in. */
export const SECRET_CARD_PREFIXES = ["card-secrets-ask-", "card-secrets-bring-"] as const;

/**
 * What the host reads for a card's screen step: the first mate's own
 * computer and a terminal step's computers for a host-set step, and for the
 * screen lock whether it holds steps back (Settings, General's Show screen
 * steps) and every computer's names.
 */
export type ScreenStepComputers = {
  home: () => string;
  /** A terminal step's computer by the id it names; absent or unknown reads as the id. */
  named?: (id: string) => string | undefined;
  /** Whether Show screen steps is on, which the screen lock follows; absent reads as on. */
  lockOn?: () => boolean;
  /**
   * The screen lock as the first mate's computer keeps it
   * (`fork_homeScreenSteps.ts`): each of the open cards that waits for its
   * screen, with the id of the card holding it, whatever Show screen steps
   * says. It remembers who holds each screen from one read to the next;
   * absent, each read takes the oldest step at each screen.
   */
  lock?: (open: readonly LockedCard[]) => ReadonlyMap<string, string>;
};

const cut = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;

/**
 * The step of a card that asks the captain to take over the task's browser:
 * a sign-in when the author said the captain signs in, else a step by hand,
 * with the site as the page to open when the author named a host.
 */
export function handoffScreenStep(handoff: {
  site?: string | undefined;
  signIn?: boolean | undefined;
  reason?: string | undefined;
}): ScreenStep {
  const site = handoff.site?.trim();
  const open =
    site && /^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/i.test(site) ? `https://${site}` : undefined;
  return screenStepSchema.parse({
    where: SCREEN_STEP_TASK_BROWSER,
    kind: handoff.signIn ? "sign-in" : "by-hand",
    input: "none",
    ...(open ? { open } : {}),
    whyOnlyYou: cut(
      // i18n-exempt: the line an author would write on the card, which is English card text like the rest of a card's words
      handoff.reason?.replace(/\s+/g, " ").trim() || "This page needs you in the browser",
      SCREEN_STEP_WHY_MAX,
    ),
  });
}

/**
 * The step the host marks a card with from facts it holds, or undefined for
 * a card none of them reaches (docs/card-authoring.md): a browser hand-off
 * (where: the task browser), a Secrets keep or bring card (the first mate's
 * computer), and a required step with a terminal command or a site. Only
 * the terminal step needs pointer or keys: the captain types the command.
 * The first fact in that order decides; nothing is read from the card's words.
 */
export function hostScreenStep(
  facts: ScreenStepFacts,
  computers: ScreenStepComputers,
): ScreenStep | undefined {
  if (facts.browserHandoff) return handoffScreenStep(facts.browserHandoff);
  if (SECRET_CARD_PREFIXES.some((prefix) => facts.id.startsWith(prefix))) {
    const where = cut(computers.home().trim(), SCREEN_STEP_WHERE_MAX);
    if (!where) return undefined;
    return screenStepSchema.parse({
      where,
      kind: "secrets",
      // A Secrets tick is a press on Infinitary's own card, and its card's time can run out while it waits.
      input: "none",
      // i18n-exempt: a stored fact the app words, shown as the author's line
      whyOnlyYou: "Secrets are kept and moved only by you",
    });
  }
  for (const step of facts.requiredActions ?? []) {
    // i18n-exempt: the line an author would write on the card, which is English card text like the rest of a card's words
    const why = cut(step.whyOnlyYou?.trim() || "Only you can do this step", SCREEN_STEP_WHY_MAX);
    if (step.terminal) {
      const on = step.terminal.on[0] ?? "";
      const where = cut((computers.named?.(on) ?? on).trim(), SCREEN_STEP_WHERE_MAX);
      if (!where) return undefined;
      return screenStepSchema.parse({
        where,
        kind: "terminal",
        input: "pointer",
        open: cut(step.terminal.command.trim(), SCREEN_STEP_OPEN_MAX),
        whyOnlyYou: why,
      });
    }
    if (step.site)
      return screenStepSchema.parse({
        where: SCREEN_STEP_TASK_BROWSER,
        kind: "by-hand",
        input: "none",
        open: `https://${step.site}`,
        whyOnlyYou: why,
      });
  }
  return undefined;
}

/**
 * The queue's order (`Screen steps`): by where, with the window's own
 * computer first (the screen the captain is at), then the task browser, then
 * the first mate's computer, then the other computers by name, and the phone
 * last, so the captain moves from screen to screen once; within a place the
 * card whose task unblocks more tasks first; then the older. `own` holds the
 * names the window's computer goes by; on the first mate's own window that is
 * the first mate's computer.
 */
export function screenStepQueue<
  Item extends { id: string; createdAt: number; screenStep: ScreenStep; taskId?: string },
>(
  items: readonly Item[],
  unblocks: (taskId: string) => number,
  places: { own?: readonly string[]; home?: string } = {},
): Item[] {
  const same = (names: readonly string[] | string | undefined, where: string) =>
    [names ?? []].flat().some((name) => name.toLowerCase() === where.toLowerCase());
  const rank = (where: string) =>
    same(places.own, where)
      ? 0
      : where === SCREEN_STEP_TASK_BROWSER
        ? 1
        : same(places.home, where)
          ? 2
          : where === SCREEN_STEP_PHONE
            ? 4
            : 3;
  const counted = (item: Item) => (item.taskId ? unblocks(item.taskId) : 0);
  return [...items].sort(
    (a, b) =>
      rank(a.screenStep.where) - rank(b.screenStep.where) ||
      a.screenStep.where.localeCompare(b.screenStep.where) ||
      counted(b) - counted(a) ||
      a.createdAt - b.createdAt ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}
