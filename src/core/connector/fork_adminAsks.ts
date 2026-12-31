import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { escapeHtml } from "@shared/cardBodyMarkup";
import { type Card, FIRSTMATE_CARD_META } from "@shared/cards";
import { ADMIN_ASK_ARG, ADMIN_ASK_CARD_PREFIX } from "@shared/fork_adminAsk";
import * as m from "@shared/i18n/messages.generated";
import { type Said, said } from "@shared/i18n/said";
import { z } from "zod";

/**
 * Fork: the changes a program holding admin controls asked for that wait for
 * the captain's consent (docs/helper/fork_admin-controls.md, "The captain's
 * consent"). Each ask is one card the app wrote from the typed value, and
 * only the captain's own press on it runs the change: the card's buttons are
 * the connect card's host operations with an argument of their own, which no
 * program's `choose`, words or call's voice presses (`windowOnlyReason`,
 * `clickOnlyForVoice`). An ask is kept in the connector's folder, so a card
 * answered after a restart still finds it.
 */

const askSchema = z.strictObject({
  id: z.string().min(1).max(32),
  service: z.string().min(1).max(128),
  action: z.string().min(1).max(128),
  value: z.record(z.string(), z.unknown()),
  words: z.string().max(20_000),
  /** The setting's name and the change, as the card said them. */
  title: z.string().max(400),
  says: z.array(z.string().max(2_000)).max(40),
  at: z.number(),
  state: z.enum(["waiting", "running", "done", "failed", "declined"]),
  answer: z.unknown().optional(),
  why: z.string().max(2_000).optional(),
  endedAt: z.number().optional(),
});
export type AdminAsk = z.infer<typeof askSchema>;

const fileSchema = z.strictObject({ version: z.literal(1), asks: z.array(askSchema) });

/** The most asks kept: the newest, with every waiting one. */
const KEPT_ASKS = 50;
/** The most asks one program may have waiting, so a loop cannot fill the captain's stack. */
export const WAITING_ASKS_PER_PROGRAM = 10;

export type AdminAsksOptions = {
  dataDir: string;
  now?: () => number;
  raiseCard: (card: Pick<Card, "id" | "title" | "meta" | "body" | "actions">) => void;
  withdrawCard: (id: string, why: string) => void;
  activity?: (line: Said) => void;
  record?: (line: Record<string, unknown>) => Promise<void>;
};

/** What a program is told of its ask: never the words of another program's. */
function askAnswer(ask: AdminAsk): Record<string, unknown> {
  return {
    ask: ask.id,
    action: ask.action,
    state: ask.state,
    ...(ask.state === "done" ? { changed: true, answer: ask.answer ?? null } : {}),
    ...(ask.why ? { why: ask.why } : {}),
  };
}

export class AdminAsks {
  private asks: AdminAsk[] = [];
  private runner: ((ask: AdminAsk) => Promise<unknown>) | undefined;
  private readonly path: string;
  private readonly now: () => number;
  /** The kept asks are read: every read and change waits for it. */
  private readonly loaded: Promise<void>;
  /**
   * The file's writes and the record's lines, one after another: a later
   * save never lands before an earlier one, and the record reads in the order
   * things happened, the ask before the captain's answer to it.
   */
  private work: Promise<void> = Promise.resolve();

  constructor(private readonly options: AdminAsksOptions) {
    this.path = join(options.dataDir, "connector", "admin-asks.json");
    this.now = options.now ?? Date.now;
    this.loaded = this.load();
  }

  private async load(): Promise<void> {
    try {
      this.asks = fileSchema.parse(JSON.parse(await readFile(this.path, "utf8"))).asks;
    } catch {
      // No file yet, or one this build cannot read: no ask waits.
      this.asks = [];
    }
    // A change that was running when the app stopped may or may not have landed.
    let interrupted = false;
    for (const ask of this.asks) {
      if (ask.state !== "running") continue;
      ask.state = "failed";
      // i18n-exempt: answered to the connected program, never shown to a person
      ask.why = "Infinitary restarted while it ran. Read the setting to see whether it changed.";
      ask.endedAt = this.now();
      interrupted = true;
    }
    if (interrupted) this.keep();
  }

  private queued(step: () => Promise<void>): Promise<void> {
    const next = this.work.then(step);
    this.work = next.catch(() => {});
    return next;
  }

  /** Writes the asks as they stand when its turn comes: the newest, with every one still open. */
  private save(): Promise<void> {
    return this.queued(async () => {
      const open = this.asks.filter((ask) => ask.state === "waiting" || ask.state === "running");
      const ended = this.asks
        .filter((ask) => !open.includes(ask))
        .slice(-Math.max(0, KEPT_ASKS - open.length));
      this.asks = [...ended, ...open].sort((a, b) => a.at - b.at);
      await mkdir(join(this.options.dataDir, "connector"), { recursive: true });
      const temporary = `${this.path}.${process.pid}.tmp`;
      await writeFile(temporary, JSON.stringify({ version: 1, asks: this.asks }), { mode: 0o600 });
      await chmod(temporary, 0o600);
      await rename(temporary, this.path);
    });
  }

  /** A save whose failure must not undo the captain's answer: the ask stands in memory and the failure is logged. */
  private keep(): void {
    void this.save().catch((error: unknown) =>
      console.warn("[connector] could not save the admin asks", error),
    );
  }

  private note(line: Record<string, unknown>): void {
    const record = this.options.record;
    if (record) void this.queued(() => record(line));
  }

  /** Every save and record line begun so far is written. */
  async settled(): Promise<void> {
    await this.loaded;
    let seen: Promise<void>;
    do {
      seen = this.work;
      await seen;
    } while (seen !== this.work);
  }

  /** The tools' own run of an ask's change, bound by the tools serving now. */
  runsThrough(run: (ask: AdminAsk) => Promise<unknown>): void {
    this.runner = run;
  }

  /**
   * Asks the captain: one card per change. The same program asking the same
   * change again while its card waits is answered with that ask, never a
   * second card. No card goes up for an ask that could not be kept.
   */
  async ask(
    input: Pick<AdminAsk, "service" | "action" | "value" | "words" | "title" | "says">,
  ): Promise<AdminAsk> {
    await this.loaded;
    const same = JSON.stringify([input.action, input.value]);
    const waiting = this.asks.filter(
      (ask) => ask.service === input.service && ask.state === "waiting",
    );
    const earlier = waiting.find((ask) => JSON.stringify([ask.action, ask.value]) === same);
    if (earlier) return earlier;
    if (waiting.length >= WAITING_ASKS_PER_PROGRAM)
      throw new Error(
        // i18n-exempt: answered to the connected program, never shown to a person
        `Nothing was asked. ${input.service} already has ${waiting.length} changes waiting for the captain's answer; wait for those cards first.`,
      );
    const ask: AdminAsk = {
      ...input,
      id: randomBytes(9).toString("base64url"),
      at: this.now(),
      state: "waiting",
    };
    this.asks.push(ask);
    try {
      await this.save();
    } catch (error) {
      this.asks = this.asks.filter((one) => one !== ask);
      throw error;
    }
    this.options.raiseCard(this.cardOf(ask));
    this.note({ did: "admin_ask", program: ask.service, ...recordOf(ask) });
    return ask;
  }

  private cardOf(ask: AdminAsk): Pick<Card, "id" | "title" | "meta" | "body" | "actions"> {
    const arg = `${ADMIN_ASK_ARG}${ask.id}`;
    return {
      id: `${ADMIN_ASK_CARD_PREFIX}${ask.id}`,
      title: m.forkAdminAskTitle({ service: ask.service, setting: ask.title }),
      meta: FIRSTMATE_CARD_META,
      body: [
        `<p>${escapeHtml(m.forkAdminAskIntro({ service: ask.service }))}</p>`,
        `<p><strong>${escapeHtml(ask.title)}</strong></p>`,
        `<ul>${ask.says.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`,
        `<p>${escapeHtml(m.forkAdminAskWords({ words: ask.words }))}</p>`,
      ].join("\n"),
      actions: [
        {
          id: `allow-${ask.id}`,
          label: m.forkAdminAskAllow(),
          variant: "primary",
          default: true,
          effect: { kind: "host", op: "connector-allow", arg },
        },
        {
          id: `not-now-${ask.id}`,
          label: m.forkAdminAskNotNow(),
          variant: "secondary",
          declines: true,
          effect: { kind: "host", op: "connector-decline", arg },
        },
      ],
    };
  }

  /** How one of a program's own asks stands, or nothing for an ask that is not its own. */
  async answer(service: string, id: string): Promise<Record<string, unknown> | undefined> {
    await this.loaded;
    const ask = this.asks.find((one) => one.id === id && one.service === service);
    return ask && askAnswer(ask);
  }

  /** How a program's asks stand, newest first. */
  async answers(service: string): Promise<Record<string, unknown>[]> {
    await this.loaded;
    return this.asks
      .filter((ask) => ask.service === service)
      .reverse()
      .slice(0, 20)
      .map(askAnswer);
  }

  /** The card's Allow: the change runs once, as the captain's own, and the ask keeps how it ended. */
  allow(arg: string): void {
    void this.loaded.then(async () => {
      const ask = this.waiting(arg);
      if (!ask) return;
      // Set before anything is awaited, so a second press of the same card finds nothing waiting.
      ask.state = "running";
      this.keep();
      try {
        // i18n-exempt: kept on the ask for the connected program, never shown to a person
        if (!this.runner) throw new Error("Infinitary's tools were not ready to run it.");
        ask.answer = (await this.runner(ask)) ?? null;
        ask.state = "done";
        this.options.activity?.(
          said("forkAdminAskAllowed", { service: ask.service, change: changeOf(ask) }),
        );
      } catch (error) {
        ask.state = "failed";
        ask.why = (error instanceof Error ? error.message : String(error)).slice(0, 2_000);
        this.options.activity?.(
          said("forkAdminAskFailed", {
            service: ask.service,
            change: changeOf(ask),
            why: ask.why,
          }),
        );
      }
      ask.endedAt = this.now();
      this.keep();
      this.note({
        did: "admin_ask_allowed",
        program: ask.service,
        ...recordOf(ask),
        ...(ask.state === "done" ? { changed: true } : { changed: false, why: ask.why }),
      });
    });
  }

  /** The card's Not now: nothing changes, and the program is told so. */
  decline(arg: string): void {
    void this.loaded.then(() => {
      const ask = this.waiting(arg);
      if (!ask) return;
      ask.state = "declined";
      // i18n-exempt: answered to the connected program, never shown to a person
      ask.why = "The captain answered Not now, so nothing was changed.";
      ask.endedAt = this.now();
      this.keep();
      this.note({ did: "admin_ask_declined", program: ask.service, ...recordOf(ask) });
    });
  }

  private waiting(arg: string): AdminAsk | undefined {
    const id = arg.slice(ADMIN_ASK_ARG.length);
    return this.asks.find((ask) => ask.id === id && ask.state === "waiting");
  }

  /** A removed program's waiting asks go with it, and their cards. */
  forget(service: string): void {
    void this.loaded.then(() => {
      const gone = this.asks.filter((ask) => ask.service === service && ask.state === "waiting");
      if (gone.length === 0) return;
      for (const ask of gone) {
        ask.state = "declined";
        // i18n-exempt: answered to the connected program, never shown to a person
        ask.why = "The program was removed before the captain answered.";
        ask.endedAt = this.now();
        // i18n-exempt: the reason is kept on the record for the crew, in English
        this.options.withdrawCard(`${ADMIN_ASK_CARD_PREFIX}${ask.id}`, "service removed");
      }
      this.keep();
    });
  }
}

/** The setting and its change in one line, for Activity. */
function changeOf(ask: AdminAsk): string {
  return `${ask.title} (${ask.says.join(", ")})`.slice(0, 600);
}

function recordOf(ask: AdminAsk): Record<string, unknown> {
  return { ask: ask.id, action: ask.action, value: ask.value, words: ask.words };
}
