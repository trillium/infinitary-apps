import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { basename } from "node:path";
import { type Card, FIRSTMATE_CARD_META } from "@shared/cards";
import { HOME } from "@shared/deviceNames";
import {
  SECRET_ASK_CARD_WORDS,
  type SecretKeep,
  type SecretKeepFile,
  type SecretKeepFileInput,
  type SecretKeepInput,
  type SecretKeepOffer,
} from "@shared/secrets";
import { askedFromAWebPage } from "../askedFromAView";
import { hostPlatform } from "../platform";
import { secretAllowsWhere } from "./approvalCard";
import { secretAskBody, secretAskCardId, secretAskTitle } from "./askCard";
import { secretAskHow } from "./askHow";
import { type KeepTrouble, keepFields } from "./askKeepLoop";
import {
  type KeptSecret,
  type SecretAskAnswer,
  SecretAskBook,
  type SecretAskEnded,
  type SecretAskInput,
  type SecretAskStatus,
  validSecretAsk,
  type WaitingSecretAsk,
} from "./asks";
import { askTemplate } from "./askTemplate";
import { SECRET_ASK_WORDS } from "./commandWords";
import type { CustodySetup } from "./custody";
import { canonical, sha256 } from "./custody";
import { dropValues, readDropFile } from "./dropRead";
import { fromAnotherWindow } from "./fromAWindow";
import type { ProtectedSecrets } from "./protected";
import { SecretDrops } from "./secretDrops";
import { OPENING_STORAGE, storageOf } from "./storageState";

/** What an ask reads of Secrets' protected owner (`SecretsSettings`' own). */
type AskOwner = { protected: ProtectedSecrets };

/**
 * Why a card stands as it does: storage locked, or the store lacks what a
 * first key needs (`CustodySetup`); a `still-` reading follows a press that
 * left it so. Each of these holds its step in Save's place.
 */
type Standing =
  | "locked"
  | "stillLocked"
  | CustodySetup
  | `still-${CustodySetup}`
  /** The key was lost or replaced: only Settings' recovery repairs it, so the card offers no Save. */
  | "recovery"
  /** The store cannot read its key: Check again reads it once more, and no Save is offered until it can. */
  | "unreadable"
  | "stillUnreadable";
type Trouble = Standing | "unavailable" | "stale";

/** The store's own reading of what it lacks, from the card's step. */
function setupOf(trouble: Trouble | undefined): CustodySetup | undefined {
  if (trouble === "no-keyring" || trouble === "still-no-keyring") return "no-keyring";
  if (trouble === "no-store" || trouble === "still-no-store") return "no-store";
  return undefined;
}

/** How the card stands for an owner's state: locked, lacking setup, or neither. */
async function standing(owner: AskOwner | undefined): Promise<Standing | undefined> {
  if (!owner) return undefined;
  const state = await owner.protected.status().catch(() => "unavailable" as const);
  if (state === "locked") return "locked";
  const setup = await owner.protected.setup(state).catch(() => undefined);
  if (setup) return setup;
  if (state === "lost" || state === "tampered") return "recovery";
  return state === "unavailable" ? "unreadable" : undefined;
}

/**
 * One of the controller's one-time passes (`SecretsSettings`' offers), as an
 * ask's card makes and spends them: an ask card's Keep is spent only by
 * `keep`, with the values the window sends (`ask` names the waiting ask).
 */
type Pass = {
  group: string;
  run: () => Promise<void>;
  place: "card" | "settings" | "keep" | "controller";
  ask?: string;
};

/** What `SecretsSettings` lends its asks to keep a secret. */
export type AskHost = {
  /** The controller's options (`SecretsSettingsOptions`, where each is described). */
  options: {
    open?: (initialize: boolean) => Promise<ProtectedSecrets>;
    unlock?: () => Promise<boolean>;
    screen?: () => Promise<boolean>;
    homeName?: () => string | undefined;
    raise: (card: Omit<Card, "author" | "priority" | "status" | "createdAt">) => void;
    withdraw: (id: string, reason: string) => void;
    changed: () => void;
    taskTitle?: (task: string) => string | undefined;
    asksFile?: string;
    asked?: (task: string | null, ended: SecretAskEnded) => void;
    taskOpen?: (task: string) => boolean;
    /** Where an ask's drop folder goes (`SecretDrops`); none offers no drop. */
    dropRoot?: string;
    /** A secret kept from a dropped file, for the feed: the names kept and the file's base name. */
    keptFromFile?: (names: string[], file: string) => void;
  };
  /** Every pass the controller holds, which its `decide` and this `keep` spend. */
  offers: Map<string, Pass>;
  /** The protected owner, opened (and set up, with `initialize`) when it is not open yet. */
  ready: (initialize?: boolean) => Promise<AskOwner | undefined>;
  /** As `ready`, or `opening` once the store has taken too long to open for a command to wait on it. */
  readyWithin: (initialize?: boolean) => Promise<AskOwner | undefined | "opening">;
  now: () => number;
  /** The owner open now, without opening one. */
  owner: () => AskOwner | undefined;
  /** Lets go of the open owner, as Unlock does, so the next read opens it again. */
  letGo: () => void;
};

/**
 * Asking the captain to keep a secret (docs/secrets.md, "Asking to keep a
 * secret"), for Settings' controller (`SecretsSettings`): each ask is
 * answered here, raised on Infinitary's own card and kept with the values
 * typed on it. The controller holds the passes; this owns the waiting asks.
 */
export class SecretAsks {
  /** The asks waiting for the captain to keep a secret, by the asker and its id. */
  private readonly asks: SecretAskBook;
  /** Each ask's latest raise, so one that waited on the screen reading yields to a newer one. */
  private readonly raises = new Map<string, number>();
  /**
   * How each ask ended since this process started, so `status <ask>` reads it
   * after its card went; an outcome already reached the asker's inbox once,
   * so none is kept across a restart.
   */
  private readonly ended = new Map<string, SecretAskEnded>();
  /** Where an ask's drop folder is made; absent where no root was given. */
  private readonly drops?: SecretDrops;
  /**
   * What dropped files gave each ask, by field: the file is already gone, so
   * these buffers hold the value until Save keeps it (or the ask ends, and
   * they are zero-filled). Never written anywhere; a restart drops them.
   */
  private readonly held = new Map<string, Map<string, { value: Buffer; file: string }>>();
  /** Why the newest drop on an ask was not taken, said on its card. */
  private readonly dropNotes = new Map<string, string>();
  /** Asks whose Save is writing now: a file landing meanwhile waits in its folder until it ends. */
  private readonly saving = new Set<string>();

  constructor(private readonly host: AskHost) {
    this.asks = new SecretAskBook(host.options.asksFile);
    if (host.options.dropRoot)
      this.drops = new SecretDrops(
        host.options.dropRoot,
        (key, path) => void this.ingest(key, path),
      );
  }

  /**
   * An agent's ask to keep secrets (docs/secrets.md, "Asking to keep a
   * secret"): names, places and a reason, never a value. It answers at once:
   * unavailable where Secrets is not offered, kept when every secret it names
   * is already kept under that name and place, or waiting while Infinitary's
   * own card asks the captain. Asking again with a waiting ask's id raises
   * nothing new.
   */
  async askToKeep(task: string | null, input: SecretAskInput): Promise<SecretAskAnswer> {
    const copied = structuredClone(input);
    if (!validSecretAsk(copied)) throw new Error("Invalid ask.");
    if (!this.host.options.open)
      return { ask: copied.id, state: "unavailable", help: SECRET_ASK_WORDS.notOffered };
    const within = await this.host.readyWithin().catch(() => undefined);
    if (within === "opening")
      return {
        ask: copied.id,
        state: "unavailable",
        help: OPENING_STORAGE.help ?? "",
        storage: "opening",
      };
    const owner = within;
    const key = SecretAskBook.key(task, copied.id);
    const waiting = this.asks.get(key);
    if (waiting) {
      await this.raiseAsItStands(waiting);
      return { ask: copied.id, state: "waiting" };
    }
    // Nothing new a crewmate could use is asked for where no use can be
    // allowed; an ask already waiting above can still be kept from its card.
    if (owner && (await secretAllowsWhere(owner.protected)) === "nowhere")
      return { ask: copied.id, state: "unavailable", help: SECRET_ASK_WORDS.cannotConfirm };
    const state = owner ? await owner.protected.status().catch(() => "unavailable" as const) : null;
    const readable = state === "available";
    const entries = readable
      ? (await owner?.protected.metadata().catch(() => undefined))?.filter(
          (one) => one.discoverable,
        )
      : state === "uninitialized"
        ? []
        : undefined;
    const fields: WaitingSecretAsk["fields"] = [];
    const already: KeptSecret[] = [];
    for (const secret of copied.secrets) {
      const name = secret.name?.trim() ?? "";
      const place = secret.place?.trim() ?? "";
      const marks = {
        ...(secret.scope?.trim() ? { scope: secret.scope.trim() } : {}),
        ...(secret.file !== undefined ? { file: secret.file } : {}),
      };
      if (secret.replace !== undefined) {
        // The card names the kept secret and its version, so it must be read now.
        if (!entries) {
          // The store's own state and repair, as a list and a bring name them.
          const stood = storageOf(state ?? "unavailable");
          return {
            ask: copied.id,
            state: "unavailable",
            help: stood.help ?? SECRET_ASK_WORDS.cannotRead,
            storage: stood.state,
          };
        }
        const entry = entries.find((one) => one.ref === secret.replace);
        if (!entry)
          return { ask: copied.id, state: "unavailable", help: SECRET_ASK_WORDS.noSuchSecret };
        fields.push({
          id: `s${fields.length + 1}`,
          name: entry.label,
          place: entry.environment ?? "",
          ...marks,
          replaces: { ref: entry.ref, version: entry.version, revision: entry.revision },
        });
        continue;
      }
      const kept = entries?.find((one) => one.label === name && (one.environment ?? "") === place);
      if (kept) already.push({ ref: kept.ref, name, place, version: kept.version });
      else fields.push({ id: `s${fields.length + 1}`, name, place, ...marks });
    }
    if (fields.length === 0) {
      const kept = { ask: copied.id, state: "kept" as const, secrets: already };
      this.ended.set(key, kept);
      return kept;
    }
    // Checked by `validSecretAsk` above; the card draws it again from its parsed elements.
    const how = copied.how === undefined ? undefined : secretAskHow(copied.how);
    const ask: WaitingSecretAsk = {
      key,
      task,
      id: copied.id,
      reason: copied.reason.trim(),
      ...(how && "html" in how ? { how: how.html } : {}),
      at: this.host.now(),
      fields,
      already,
    };
    this.ended.delete(key);
    this.asks.put(ask);
    await this.raiseAsk(ask, await standing(owner ?? undefined));
    this.host.options.changed();
    return { ask: copied.id, state: "waiting" };
  }

  /** One asker's ask by its id: waiting, or how it ended; none for an id it never asked with. */
  askStatus(task: string | null, id: string): SecretAskStatus | undefined {
    const key = SecretAskBook.key(task, id);
    if (this.asks.get(key)) return { ask: id, state: "waiting" };
    return this.ended.get(key);
  }

  /** The asker withdrew its waiting ask: its card goes, and nothing is kept. */
  cancelAsk(task: string | null, id: string): boolean {
    const key = SecretAskBook.key(task, id);
    if (!this.asks.get(key)) return false;
    this.endAsk(key, { ask: id, state: "withdrawn", why: SECRET_ASK_WORDS.cancelled }, false);
    return true;
  }

  /**
   * Raises each ask that waited through a restart again, with new passes:
   * the card an earlier process raised is inert. A closed task's ask ends.
   */
  async resumeAsks(): Promise<void> {
    const raised: Promise<void>[] = [];
    for (const ask of this.asks.all()) {
      if (ask.task && this.host.options.taskOpen && !this.host.options.taskOpen(ask.task)) {
        this.endAsk(ask.key, { ask: ask.id, state: "withdrawn", why: SECRET_ASK_WORDS.closed });
        continue;
      }
      raised.push(this.raiseAsItStands(ask));
    }
    await Promise.all(raised);
  }

  /** A restore or Start over replaced the home: what each waiting ask replaces is read again. */
  homeReplaced(): void {
    for (const ask of this.asks.all()) void this.reaskAfterReplace(ask);
  }

  /** The app is closing: no drop folder is watched any more (`SecretDrops.stop`). */
  stop(): void {
    this.drops?.stop();
  }

  private askCardId(ask: WaitingSecretAsk): string {
    return secretAskCardId(ask.task, ask.id);
  }

  /**
   * Raises an ask's card as storage stands now: a locked store, or one with
   * no keyring or no store at all, gets its step at once, so nobody types a
   * value Save cannot keep.
   */
  private async raiseAsItStands(ask: WaitingSecretAsk): Promise<void> {
    const owner = await this.host.ready().catch(() => undefined);
    const now = await standing(owner);
    const current = this.asks.get(ask.key);
    if (current) await this.raiseAsk(current, now);
  }

  /**
   * Infinitary's own card for one ask. Save secret carries the fields the
   * window draws (`SecretKeepOffer`) and its id is a pass only `keep`
   * spends, with the values; Don't save is an ordinary one-time pass.
   * While storage is locked and this computer can unlock it, Unlock is the
   * card's step: a warning heads the body saying what to do, and Unlock takes
   * Save's place, fields and all, until storage opens (`stillLocked` after an
   * Unlock that left it locked). A store lacking what a first key needs
   * does the same with its own step (docs/secrets.md, "When the store needs
   * setting up"): Set up keyring, which makes the keyring through the
   * store's own prompt, or Check again with what to install, which runs no
   * prompt. Any other `trouble` puts why the card changed above the reason;
   * a Save's own is `answered`: Save's answer already says it in the window
   * or phone that pressed it, so the body does not say it again.
   */
  private async raiseAsk(ask: WaitingSecretAsk, trouble?: Trouble, answered = false) {
    const raise = (this.raises.get(ask.key) ?? 0) + 1;
    this.raises.set(ask.key, raise);
    const setup = setupOf(trouble);
    const locked = trouble === "locked" || trouble === "stillLocked";
    const unreadable = trouble === "unreadable" || trouble === "stillUnreadable";
    // Neither can keep a value now, so the card offers no Save until the repair.
    const cannotKeep = unreadable || trouble === "recovery";
    // Where the store's prompt has no screen, the card opens none: it says so instead.
    // The reading waits on systemctl, so it comes before the passes change, and
    // a raise that a newer one overtook meanwhile, or an ask that ended, raises nothing.
    const screen = this.host.options.screen;
    const noScreen =
      (locked || setup === "no-keyring") && screen !== undefined && !(await screen());
    if (this.raises.get(ask.key) !== raise || !this.asks.get(ask.key)) return;
    const group = `ask-${ask.key}`;
    for (const [id, offer] of this.host.offers)
      if (offer.group === group) this.host.offers.delete(id);
    const words = SECRET_ASK_CARD_WORDS;
    const mac = hostPlatform() === "darwin";
    const dont = randomUUID();
    this.host.offers.set(dont, {
      group,
      place: "card",
      run: async () => this.endAsk(ask.key, { ask: ask.id, state: "not-kept" }),
    });
    const unlock = unreadable
      ? randomUUID()
      : (locked || setup) && this.host.options.unlock && !noScreen
        ? randomUUID()
        : undefined;
    if (unlock)
      this.host.offers.set(unlock, {
        group,
        place: "card",
        run: async () => {
          // With no store, Check again only reads it again: no prompt can help.
          const unlocked =
            setup === "no-store" || unreadable ? false : await this.host.options.unlock?.();
          const owner = this.host.owner();
          if (owner && owner.protected.availability !== "available") this.host.letGo();
          const now = unlocked
            ? undefined
            : await standing(await this.host.ready().catch(() => undefined));
          const current = this.asks.get(ask.key);
          if (!current) return;
          // Files that waited for storage to open are read now, whichever press opened it.
          if (!now) void this.drops?.rescan(ask.key);
          // The same reading after the press is said as still so; a new one as itself.
          const still =
            now === "locked" && locked
              ? "stillLocked"
              : now === "unreadable" && unreadable
                ? "stillUnreadable"
                : now && now === setup
                  ? (`still-${now}` as const)
                  : now;
          await this.raiseAsk(current, still);
        },
      });
    const keep = unlock || cannotKeep ? undefined : randomUUID();
    if (keep)
      this.host.offers.set(keep, { group, run: async () => {}, place: "keep", ask: ask.key });
    const held = this.held.get(ask.key);
    const offer: SecretKeepOffer = {
      ...(this.drops ? { drop: true as const } : {}),
      ...(this.drops && (ask.fields.length > 1 || ask.fields.some((f) => f.scope || f.file))
        ? { template: true as const }
        : {}),
      fields: ask.fields.map((field) => ({
        id: field.id,
        name: field.name,
        ...(field.place ? { place: field.place } : {}),
        ...(field.scope ? { scope: field.scope } : {}),
        ...(field.file !== undefined ? { file: field.file } : {}),
        ...(held?.has(field.id) ? { filled: held.get(field.id)?.file } : {}),
        ...(field.replaces
          ? { replaces: { ref: field.replaces.ref, version: field.replaces.version } }
          : {}),
      })),
    };
    let lock: { title: string; how: string } | undefined;
    let notice: string | undefined;
    if (setup) {
      lock = words.setup(setup, trouble?.startsWith("still-") === true);
      if (!unlock && !answered) notice = lock.title;
    } else if (locked) {
      lock = words.lock(trouble === "stillLocked", mac);
      // Where nothing can unlock it, the card says so and keeps Save, as before.
      if (!unlock && !answered) notice = lock.title;
    } else if (unreadable) {
      lock = words.unreadable(trouble === "stillUnreadable");
    } else if (trouble && !answered)
      notice = words[trouble as "recovery" | "unavailable" | "stale"];
    if (noScreen) notice = words.noScreen(this.host.options.homeName?.() ?? HOME.The);
    else if (this.dropNotes.has(ask.key)) notice = this.dropNotes.get(ask.key);
    const taskTitle = ask.task ? (this.host.options.taskTitle?.(ask.task) ?? null) : null;
    // Whoever asked answers a reply under the card, and its head names them:
    // a crewmate's ask heads with its task, the first mate's with the first mate.
    this.host.options.raise({
      id: this.askCardId(ask),
      title: secretAskTitle(ask),
      body: secretAskBody(ask, taskTitle, notice, unlock ? lock : undefined),
      meta: taskTitle ?? FIRSTMATE_CARD_META,
      answeredBy: ask.task ? "crewmate" : "firstmate",
      ...(ask.task ? { taskId: ask.task } : {}),
      actions: [
        {
          id: dont,
          label: words.dontSave,
          variant: "ghost" as const,
          declines: true,
          effect: { kind: "host" as const, op: "secrets-decision" as const, arg: dont },
        },
        ...(unlock
          ? [
              {
                id: unlock,
                label: unreadable
                  ? words.unreadable(false).button
                  : setup
                    ? words.setup(setup, false).button
                    : words.unlock,
                default: true,
                variant: "primary" as const,
                effect: { kind: "host" as const, op: "secrets-decision" as const, arg: unlock },
              },
            ]
          : []),
        ...(keep
          ? [
              {
                id: keep,
                label: words.save(ask.fields.length > 1),
                default: true,
                variant: "primary" as const,
                effect: {
                  kind: "host" as const,
                  op: "secrets-keep" as const,
                  arg: JSON.stringify(offer),
                },
              },
            ]
          : []),
      ],
    });
    // After the card, so a restart's raises never wait on the folder; an ask that ended meanwhile leaves none behind.
    if (this.drops && !setup) {
      await this.drops.open(ask.key).catch(() => undefined);
      if (!this.asks.get(ask.key)) void this.drops.close(ask.key);
    }
  }

  /** The ask ended: its passes stop working, its card goes, and its asker hears once. */
  private endAsk(key: string, ended: SecretAskEnded, tell = true): void {
    const ask = this.asks.drop(key);
    if (!ask) return;
    this.ended.set(key, ended);
    this.letGoOfDrop(key);
    const group = `ask-${key}`;
    for (const [id, offer] of this.host.offers)
      if (offer.group === group) this.host.offers.delete(id);
    this.host.options.withdraw(this.askCardId(ask), SECRET_ASK_CARD_WORDS.ended);
    if (tell) this.host.options.asked?.(ask.task, ended);
    this.host.options.changed();
  }

  /** After a restore or Start over, what a waiting ask replaces is read again from the new home. */
  private async reaskAfterReplace(ask: WaitingSecretAsk): Promise<void> {
    if (!ask.fields.some((field) => field.replaces)) {
      await this.raiseAsItStands(ask);
      return;
    }
    const owner = await this.host.ready().catch(() => undefined);
    const entries = owner ? await owner.protected.metadata().catch(() => []) : [];
    const fields = ask.fields.flatMap((field) => {
      if (!field.replaces) return [field];
      const entry = entries.find((one) => one.ref === field.replaces?.ref && one.discoverable);
      return entry
        ? [
            {
              ...field,
              replaces: { ref: entry.ref, version: entry.version, revision: entry.revision },
            },
          ]
        : [];
    });
    if (fields.length === 0) {
      this.endAsk(ask.key, { ask: ask.id, state: "withdrawn", why: SECRET_ASK_WORDS.noSuchSecret });
      return;
    }
    const next = { ...ask, fields };
    this.asks.put(next);
    await this.raiseAsk(next, fields.length === ask.fields.length ? undefined : "stale");
  }

  /**
   * Keep on an ask card (`inf:secrets:keep`), from the window that shows
   * it: here, another Mac or the phone. Its pass is spent once, and only
   * with one value for every field the card asked for, typed or taken from a
   * dropped file the host holds; each value goes straight to the protected
   * owner, as Settings' Add secret does, and is zero-filled. Nothing records
   * a value. A Keep that cannot finish leaves the card up with a new pass and
   * says why on it.
   */
  async keep(input: SecretKeepInput): Promise<SecretKeep> {
    const words = SECRET_ASK_CARD_WORDS;
    const offer = this.host.offers.get(input.pass);
    const ask = offer?.place === "keep" && offer.ask ? this.asks.get(offer.ask) : undefined;
    if (!offer || !ask) return { kept: false, words: words.gone };
    if (ask.task && this.host.options.taskOpen && !this.host.options.taskOpen(ask.task)) {
      this.endAsk(ask.key, { ask: ask.id, state: "withdrawn", why: SECRET_ASK_WORDS.closed });
      return { kept: false, words: words.closed };
    }
    const values = new Map<string, string>();
    for (const one of input.values) {
      if (values.has(one.field)) return { kept: false, words: words.empty };
      values.set(one.field, one.value);
    }
    const held = this.held.get(ask.key);
    if (ask.fields.some((field) => !values.get(field.id) && !held?.has(field.id)))
      return { kept: false, words: words.empty };
    if ([...values.keys()].some((id) => !ask.fields.some((field) => field.id === id)))
      return { kept: false, words: words.empty };
    // Spent before anything is written, so a second Keep in flight does nothing.
    for (const [id, one] of this.host.offers)
      if (one.group === offer.group) this.host.offers.delete(id);
    const typed: Buffer[] = [];
    /** The fields whose value came from a dropped file and not from the typed values, by file. */
    const fromFile = new Map<string, string>();
    const buffers = new Map<string, Buffer>();
    for (const field of ask.fields) {
      const text = values.get(field.id);
      if (text) {
        const buffer = Buffer.from(text);
        typed.push(buffer);
        buffers.set(field.id, buffer);
      } else {
        // A copy, so a newer drop that replaces the held value zero-fills its own buffer
        // while this Save is still writing.
        const buffer = Buffer.from(held?.get(field.id)?.value as Buffer);
        typed.push(buffer);
        buffers.set(field.id, buffer);
        fromFile.set(field.id, held?.get(field.id)?.file ?? "");
      }
    }
    values.clear();
    this.saving.add(ask.key);
    let kept: (KeptSecret & { field: string })[] = [];
    let left: WaitingSecretAsk["fields"] = [];
    let trouble: KeepTrouble | undefined;
    try {
      const owner = await this.host.ready(true).catch(() => undefined);
      const state = owner
        ? await owner.protected.status().catch(() => "unavailable" as const)
        : null;
      if (!owner || state !== "available") {
        // A store with no keyring or none at all says so, never to try Save again.
        const setup =
          owner && (state === "unavailable" || state === "uninitialized")
            ? await owner.protected.setup(state).catch(() => undefined)
            : undefined;
        trouble =
          state === "locked"
            ? "locked"
            : setup
              ? setup
              : state === "lost" || state === "tampered"
                ? "recovery"
                : "unreadable";
        // As Unlock does: only an owner that is itself no longer open is let go,
        // never one whose custody locked while its uses still wait or run.
        if (owner && owner.protected.availability !== "available") this.host.letGo();
      } else {
        const done = await keepFields(owner, ask.fields, buffers);
        kept = done.kept;
        left = done.left;
        trouble = done.trouble;
        await this.journalDropped(owner.protected, ask, kept, fromFile).catch(() => undefined);
      }
    } catch {
      trouble = "unavailable";
    } finally {
      this.saving.delete(ask.key);
      for (const buffer of typed) buffer.fill(0);
      buffers.clear();
      // A held value that was kept is gone from memory; one still to keep stays for the next Save.
      for (const one of kept) {
        held?.get(one.field)?.value.fill(0);
        held?.delete(one.field);
      }
    }
    const plain = kept.map(({ field: _, ...secret }) => secret);
    const allFromFile = plain.length > 0 && kept.every((one) => fromFile.has(one.field));
    if (!trouble) {
      this.endAsk(ask.key, {
        ask: ask.id,
        state: "kept",
        secrets: [...ask.already, ...plain],
        ...(allFromFile ? { from: "file" as const } : {}),
      });
      return { kept: true };
    }
    // What was kept stays kept; the card asks again only for the rest.
    const remaining = plain.length || trouble === "stale" ? left : ask.fields;
    if (remaining.length === 0) {
      // Everything it replaced is gone: nothing is left to ask for.
      this.endAsk(
        ask.key,
        plain.length
          ? { ask: ask.id, state: "kept", secrets: [...ask.already, ...plain] }
          : { ask: ask.id, state: "withdrawn", why: SECRET_ASK_WORDS.noSuchSecret },
      );
      return plain.length ? { kept: true } : { kept: false, words: SECRET_ASK_CARD_WORDS.gone };
    }
    const next: WaitingSecretAsk = {
      ...ask,
      fields: remaining,
      already: [...ask.already, ...plain],
    };
    this.asks.put(next);
    await this.raiseAsk(next, trouble, true);
    this.host.options.changed();
    // A file that landed while Save wrote is read now, like one left in the folder.
    void this.drops?.rescan(ask.key);
    return {
      kept: false,
      words:
        trouble === "locked" || trouble === "unreadable" || setupOf(trouble)
          ? SECRET_ASK_CARD_WORDS.notSaved
          : SECRET_ASK_CARD_WORDS[trouble as "recovery" | "unavailable" | "stale"],
    };
  }

  /** The drop folder's own words for a window: its template, or showing the folder. */
  async dropRequest(input: SecretKeepFileInput): Promise<SecretKeepFile> {
    const words = SECRET_ASK_CARD_WORDS;
    const offer = this.host.offers.get(input.pass);
    const ask = offer?.place === "keep" && offer.ask ? this.asks.get(offer.ask) : undefined;
    if (!offer || !ask || !this.drops) return { taken: false, words: words.gone };
    // A path or a folder names the first mate's own computer: a window elsewhere sends the
    // file's bytes instead and never makes this computer read or show one. A web page takes
    // no file at all and only reads the template.
    if (
      ((input.path !== undefined || input.show) && fromAnotherWindow()) ||
      ((input.path !== undefined || input.show || input.bytes !== undefined) && askedFromAWebPage())
    )
      return { taken: false, words: words.dropRefused("not-a-file") };
    if (input.show) {
      const folder = await this.drops.open(ask.key).catch(() => undefined);
      if (!folder) return { taken: false, words: words.dropRefused("not-a-file") };
      return { taken: false, folder };
    }
    if (input.template) return { taken: false, template: askTemplate(ask) };
    const owner = this.host.owner() ?? (await this.host.ready().catch(() => undefined));
    if (!owner || !(await this.takesDrops(owner))) return { taken: false, words: words.dropWaits };
    const folder = await this.drops.open(ask.key).catch(() => undefined);
    if (!folder) return { taken: false, words: words.dropRefused("not-a-file") };
    if (input.path !== undefined) {
      const taken = await this.take(ask.key, input.path, input.name);
      return taken ? { taken: false, words: taken } : { taken: true };
    }
    const bytes = Buffer.from(input.bytes ?? "", "base64");
    try {
      const taken = await this.takeBytes(ask.key, bytes, input.name ?? "file");
      return taken ? { taken: false, words: taken } : { taken: true };
    } finally {
      bytes.fill(0);
    }
  }

  /**
   * Whether a file may be read now. A store that is open, or one never set up
   * (the card's Save sets it up), can keep what the file holds; a locked or
   * unreadable one shows no field, so a file waits in its folder instead.
   */
  private async takesDrops(owner: { protected: ProtectedSecrets }): Promise<boolean> {
    const state = await owner.protected.status().catch(() => "unavailable" as const);
    return state === "available" || state === "uninitialized";
  }

  /** A file landed in an ask's folder: take it when storage is open, else leave it for the next scan. */
  private async ingest(key: string, path: string): Promise<void> {
    if (!this.asks.get(key) || this.saving.has(key)) return;
    const owner = this.host.owner() ?? (await this.host.ready().catch(() => undefined));
    if (!owner || !(await this.takesDrops(owner))) return;
    const why = await this.take(key, path);
    if (why && !this.saving.has(key)) await this.said(key, why);
  }

  /** Reads a file at a path, then removes it once its values are held; returns why it was not taken. */
  private async take(key: string, path: string, name?: string): Promise<string | undefined> {
    const ask = this.asks.get(key);
    if (!ask) return SECRET_ASK_CARD_WORDS.gone;
    const read = await readDropFile(path);
    if (!Buffer.isBuffer(read)) return SECRET_ASK_CARD_WORDS.dropRefused(read.refused);
    try {
      const why = await this.takeBytes(key, read, name ?? basename(path), async () => {
        await rm(path, { force: true });
        return true;
      });
      return why;
    } finally {
      read.fill(0);
    }
  }

  /** Holds what the bytes give the ask's fields and fills its card; `remove` takes the file away first. */
  private async takeBytes(
    key: string,
    bytes: Buffer,
    name: string,
    remove?: () => Promise<boolean>,
  ): Promise<string | undefined> {
    const ask = this.asks.get(key);
    if (!ask) return SECRET_ASK_CARD_WORDS.gone;
    // Same step as the held write. A window is told to send the file again, so it never
    // removes a copy whose value was not held; the folder scan keeps its file for later.
    if (this.saving.has(key)) return SECRET_ASK_CARD_WORDS.dropRefused("changed");
    const base = basename(name);
    const got = dropValues(bytes, base, ask.fields, new Set(this.held.get(key)?.keys()));
    if ("refused" in got) return SECRET_ASK_CARD_WORDS.dropRefused(got.refused);
    if (got.extra.length > 0) {
      for (const value of got.values.values()) value.fill(0);
      return SECRET_ASK_CARD_WORDS.dropExtra;
    }
    const held = this.held.get(key) ?? new Map<string, { value: Buffer; file: string }>();
    this.held.set(key, held);
    for (const [field, value] of got.values) {
      held.get(field)?.value.fill(0);
      held.set(field, { value, file: base });
    }
    // The file goes as soon as its values are held, so it is never left lying about.
    const removed = remove ? await remove().catch(() => false) : true;
    this.dropNotes.delete(key);
    await this.raiseAsItStands(ask);
    this.host.options.changed();
    return removed ? undefined : SECRET_ASK_CARD_WORDS.dropNotRemoved;
  }

  /** Says on the card why a drop was not taken. */
  private async said(key: string, words: string): Promise<void> {
    const ask = this.asks.get(key);
    if (!ask) return;
    this.dropNotes.set(key, words);
    await this.raiseAsItStands(ask);
  }

  /** The ask ended: its folder and everything held for it go. */
  private letGoOfDrop(key: string): void {
    for (const one of this.held.get(key)?.values() ?? []) one.value.fill(0);
    this.held.delete(key);
    this.dropNotes.delete(key);
    void this.drops?.close(key);
  }

  /** The journal's lines for fields kept from a file: its base name and the references, never a value. */
  private async journalDropped(
    owner: ProtectedSecrets,
    ask: WaitingSecretAsk,
    kept: readonly (KeptSecret & { field: string })[],
    fromFile: ReadonlyMap<string, string>,
  ): Promise<void> {
    const byFile = new Map<string, { refs: string[]; names: string[] }>();
    for (const one of kept) {
      const file = fromFile.get(one.field);
      if (!file) continue;
      const at = byFile.get(file) ?? { refs: [], names: [] };
      at.refs.push(one.ref);
      at.names.push(one.name);
      byFile.set(file, at);
    }
    for (const [file, { refs, names }] of byFile) {
      const request = randomUUID();
      const facts = { ask: ask.key, file, refs };
      await owner.journalBring({
        kind: "requested",
        request,
        intent: `${ask.key}:${request}`,
        inputDigest: sha256(canonical(facts)),
        digest: sha256(canonical({ request, facts })),
        secrets: refs,
        program: "",
        reason: ask.reason,
        rule: "ask",
        dropped: file,
      });
      await owner.journalBring({ kind: "consumed", request });
      await owner.journalBring({ kind: "completed", request, exitCode: 0 });
      this.host.options.keptFromFile?.(names, file);
    }
  }
}
