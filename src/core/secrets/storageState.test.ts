import type { Card } from "@shared/cards";
import { SECRET_ASK_CARD_WORDS, secretKeepFields } from "@shared/secrets";
import { afterEach, describe, expect, it, vi } from "vitest";
import { disposableCustody } from "../../../tests/helpers/disposableCustody";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { hostEnv } from "../hostEnv";
import { type SecretBringRequest, SecretBrings } from "./bring";
import { SECRETS_STORAGE_WORDS } from "./commandWords";
import { ProtectedSecrets } from "./protected";
import { SecretsSettings } from "./settings";
import { STORAGE_OPENING_MS } from "./storageState";

// Intent: SCR-1533, planned in FORK-441 (piece "secrets-storage-states", the
// captain approved it): a task-facing Secrets answer says whether storage on
// the computer that keeps it is open, locked, cannot read its key or is still
// opening, with what repairs it. SCR-1533 listed `[]` on a store opened while
// locked, which reads as nothing kept, then met "Secrets storage cannot be
// read" and one-minute timeouts. Custody is the disposable stand-in; the
// controller, its asks, brings and the store's own status are real.
const STRIPE = { name: "Stripe test key", place: "Test" };
type Raised = Omit<Card, "author" | "priority" | "status" | "createdAt">;

function fixture(opens: () => Promise<ProtectedSecrets> | undefined = () => undefined) {
  const custody = disposableCustody();
  const dir = scratchDir("secret-storage-state-");
  const cards: Raised[] = [];
  let unlocks = 0;
  const settings = new SecretsSettings({
    open: (initialize) =>
      opens() ??
      ProtectedSecrets.open({
        dir,
        custody,
        initialize,
        environment: () => ({}),
        authentication: { available: async () => true, confirm: async () => true },
      }),
    unlock: async () => {
      unlocks += 1;
      custody.state = "open";
      return true;
    },
    raise: (card) => {
      cards.push(card);
    },
    withdraw: () => {},
    changed: () => {},
    asked: () => {},
    taskTitle: () => "Wire up the checkout",
  });
  const brings = new SecretBrings({
    owner: async (initialize) => {
      const owner = await settings.readyWithin(initialize);
      return owner === "opening" ? owner : owner?.protected;
    },
    unlock: () => settings.unlockStorage(),
    offered: true,
    environment: () => hostEnv({}),
    raise: (card) => {
      cards.push(card);
    },
    withdraw: () => {},
    changed: () => {},
    brought: () => {},
    taskOpen: () => true,
    taskTitle: () => "Deploy the staging site",
  });
  const command = settings.commandFor({ task: "task-a" });
  const labels = () => cards.at(-1)?.actions.map((action) => action.label);
  const press = async (label: string) => {
    const effect = cards.at(-1)?.actions.find((action) => action.label === label)?.effect;
    if (effect?.kind !== "host" || effect.op !== "secrets-decision" || !effect.arg)
      throw new Error(`No ${label} on the card.`);
    if (brings.owns(effect.arg)) await brings.decide(effect.arg);
    else await settings.decide(effect.arg);
  };
  return { custody, settings, brings, command, cards, labels, press, unlocks: () => unlocks };
}

const keep = (id: string, replace?: string) => ({
  id,
  reason: "Wire up the checkout",
  secrets: [replace ? { replace } : STRIPE],
});
const bring = (id: string, replace?: string): SecretBringRequest => ({
  id,
  reason: "Move the staging keys out of Automic Vault",
  from: {
    tool: "Automic Vault",
    source: { run: ["/usr/bin/env"] },
    reads: "env0",
    secrets: [replace ? { name: "TOKEN", replace } : { name: "TOKEN", place: "Staging" }],
  },
});

afterEach(() => {
  vi.useRealTimers();
});

describe("which state Secrets storage is in", () => {
  it("a list names open, locked, key-unreadable and lost, each with what repairs it", async () => {
    const f = fixture();
    expect(await f.command.storage?.()).toEqual({ state: "open" });
    // A store that first opens locked lists nothing, which is why the state rides beside it.
    const locked = fixture();
    locked.custody.state = "locked";
    expect(await locked.command.list()).toEqual([]);
    expect(await locked.command.storage?.()).toEqual({
      state: "locked",
      help: SECRETS_STORAGE_WORDS.locked,
    });
    const unreadable = fixture();
    unreadable.custody.state = "unavailable";
    expect(await unreadable.command.storage?.()).toEqual({
      state: "key-unreadable",
      help: SECRETS_STORAGE_WORDS.keyUnreadable,
    });
    // The key slot emptied beside a store that holds data: only recovery repairs it.
    const lost = fixture();
    await lost.settings.put({
      ref: "webhook",
      label: "Webhook secret",
      value: "whsec_invented",
      expectedVersion: 0,
      expectedRevision: null,
      environment: "",
    });
    lost.custody.slots.clear();
    expect(await lost.command.storage?.()).toEqual({
      state: "key-unreadable",
      help: SECRETS_STORAGE_WORDS.keyLost,
    });
  });

  it("an unlock done elsewhere shows on the next read without a restart", async () => {
    const f = fixture();
    f.custody.state = "locked";
    expect((await f.command.storage?.())?.state).toBe("locked");
    f.custody.state = "open";
    expect(await f.command.storage?.()).toEqual({ state: "open" });
  });

  it("a store that has not finished opening answers opening before the command's minute ends", async () => {
    vi.useFakeTimers();
    // SCR-1533's stand-in: a store whose open never answers. Before this change a list waited
    // on it for the whole minute and the command ended "did not answer in time".
    const f = fixture(() => new Promise<ProtectedSecrets>(() => {}));
    const answered: unknown[] = [];
    void f.command.storage?.().then((storage) => answered.push(storage));
    const asked = f.settings.askToKeep("task-a", keep("a"));
    const injected = f.command.inject({
      id: "run-1",
      reason: "Upload",
      cwd: scratchDir("secret-storage-state-cwd-"),
      argv: ["/bin/true"],
      env: { KEY: "stripe" },
    });
    await vi.advanceTimersByTimeAsync(STORAGE_OPENING_MS - 1);
    expect(answered).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(answered).toEqual([{ state: "opening", help: SECRETS_STORAGE_WORDS.opening }]);
    expect(await asked).toEqual({
      ask: "a",
      state: "unavailable",
      help: SECRETS_STORAGE_WORDS.opening,
      storage: "opening",
    });
    expect(await injected).toMatchObject({ state: "unavailable" });
    expect(f.cards).toEqual([]);
  });
});

describe("a bring on storage that cannot keep it now", () => {
  it("on a locked store raises its card with Unlock, and Bring once unlocked", async () => {
    const f = fixture();
    f.custody.state = "locked";
    expect(await f.brings.commandFor("task-a").bring(bring("b"))).toEqual({
      bring: "b",
      state: "waiting",
    });
    expect(f.labels()).toEqual(["Don't bring", SECRET_ASK_CARD_WORDS.unlock]);
    expect(f.cards.at(-1)?.body).toContain(SECRET_ASK_CARD_WORDS.lock(false, false).title);
    await f.press(SECRET_ASK_CARD_WORDS.unlock);
    expect(f.unlocks()).toBe(1);
    expect(f.labels()).toEqual(["Don't bring", "Bring into Secrets"]);
  });

  it("on a locked store a bring that needs the kept names answers locked, with no card", async () => {
    const f = fixture();
    f.custody.state = "locked";
    expect(await f.brings.commandFor("task-a").bring(bring("b", "stripe"))).toEqual({
      bring: "b",
      state: "unavailable",
      help: SECRETS_STORAGE_WORDS.locked,
      storage: "locked",
    });
    expect(f.cards).toEqual([]);
  });

  it("on a store whose key cannot be read answers key-unreadable with the repair, with no card", async () => {
    const f = fixture();
    f.custody.state = "unavailable";
    expect(await f.brings.commandFor("task-a").bring(bring("b"))).toEqual({
      bring: "b",
      state: "unavailable",
      help: SECRETS_STORAGE_WORDS.keyUnreadable,
      storage: "key-unreadable",
    });
    expect(f.cards).toEqual([]);
  });

  it("a bring waiting on a store that never opened answers opening", async () => {
    vi.useFakeTimers();
    const f = fixture(() => new Promise<ProtectedSecrets>(() => {}));
    const started = f.brings.commandFor("task-a").bring(bring("b"));
    await vi.advanceTimersByTimeAsync(STORAGE_OPENING_MS);
    expect(await started).toEqual({
      bring: "b",
      state: "unavailable",
      help: SECRETS_STORAGE_WORDS.opening,
      storage: "opening",
    });
  });
});

describe("an ask on storage that cannot keep it now", () => {
  it("on a locked store comes up with Unlock; one that replaces a kept secret says locked", async () => {
    const f = fixture();
    f.custody.state = "locked";
    await f.settings.askToKeep("task-a", keep("a"));
    expect(f.labels()).toEqual([SECRET_ASK_CARD_WORDS.dontSave, SECRET_ASK_CARD_WORDS.unlock]);
    expect(await f.settings.askToKeep("task-a", keep("r", "stripe"))).toEqual({
      ask: "r",
      state: "unavailable",
      help: SECRETS_STORAGE_WORDS.locked,
      storage: "locked",
    });
  });

  it("on a store whose key cannot be read offers Check again and no Save, and says so on a replace", async () => {
    const f = fixture();
    f.custody.state = "unavailable";
    expect(await f.settings.askToKeep("task-a", keep("a"))).toEqual({ ask: "a", state: "waiting" });
    expect(f.labels()).toEqual([
      SECRET_ASK_CARD_WORDS.dontSave,
      SECRET_ASK_CARD_WORDS.unreadable(false).button,
    ]);
    const card = f.cards.at(-1) as Raised;
    expect(secretKeepFields({ ...card, author: "host" })).toBeUndefined();
    expect(card.body).toContain(SECRET_ASK_CARD_WORDS.unreadable(false).title);
    expect(await f.settings.askToKeep("task-a", keep("r", "stripe"))).toEqual({
      ask: "r",
      state: "unavailable",
      help: SECRETS_STORAGE_WORDS.keyUnreadable,
      storage: "key-unreadable",
    });
    // Check again on a store still unreadable says so, and Save returns once it can be read.
    await f.press(SECRET_ASK_CARD_WORDS.unreadable(false).button);
    expect(f.cards.at(-1)?.body).toContain(SECRET_ASK_CARD_WORDS.unreadable(true).title);
    f.custody.state = "open";
    await f.press(SECRET_ASK_CARD_WORDS.unreadable(false).button);
    expect(f.labels()).toContain(SECRET_ASK_CARD_WORDS.save(false));
  });

  it("a Save pressed after the key became unreadable answers Nothing was saved, and the card says why", async () => {
    const f = fixture();
    await f.settings.askToKeep("task-a", keep("a"));
    const { pass } = secretKeepFields({ ...(f.cards.at(-1) as Raised), author: "host" }) ?? {
      pass: "",
    };
    f.custody.state = "unavailable";
    expect(await f.settings.keep({ pass, values: [{ field: "s1", value: "sk_invented" }] })).toEqual(
      { kept: false, words: SECRET_ASK_CARD_WORDS.notSaved },
    );
    expect(f.labels()).toEqual([
      SECRET_ASK_CARD_WORDS.dontSave,
      SECRET_ASK_CARD_WORDS.unreadable(false).button,
    ]);
  });
});
