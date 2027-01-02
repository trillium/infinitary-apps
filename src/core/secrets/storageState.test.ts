import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Card } from "@shared/cards";
import { HOME } from "@shared/deviceNames";
import { secretBringRows } from "@shared/secretBring";
import { SECRET_ASK_CARD_WORDS, secretKeepFields } from "@shared/secrets";
import { type SecretsStillLocked, STILL_LOCKED_WORDS } from "@shared/secretsUnlock";
import { placedSecretBringAnswerSchema } from "@shared/workSecrets";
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

function fixture(
  opens: () => Promise<ProtectedSecrets> | undefined = () => undefined,
  options: { unlockable?: boolean; refused?: SecretsStillLocked } = {},
) {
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
      if (options.refused) return options.refused;
      custody.state = "open";
      return "opened";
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
      const owner = await settings.readyFresh(initialize);
      return owner === "opening" ? owner : owner?.protected;
    },
    ...(options.unlockable === false ? {} : { unlock: () => settings.unlockStorage() }),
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
  const offerOf = () => {
    const card = cards.at(-1);
    const found = card && secretBringRows({ ...card, author: "host" });
    if (!found) throw new Error("The card offers no rows.");
    return found;
  };
  const press = async (label: string) => {
    const effect = cards.at(-1)?.actions.find((action) => action.label === label)?.effect;
    if (effect?.kind !== "host" || effect.op !== "secrets-decision" || !effect.arg)
      throw new Error(`No ${label} on the card.`);
    if (brings.owns(effect.arg)) await brings.decide(effect.arg);
    else await settings.decide(effect.arg);
  };
  return {
    custody,
    settings,
    brings,
    command,
    cards,
    labels,
    offerOf,
    press,
    unlocks: () => unlocks,
  };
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
    expect(f.cards.at(-1)?.body).toContain(SECRET_ASK_CARD_WORDS.lock(undefined, false).title);
    await f.press(SECRET_ASK_CARD_WORDS.unlock);
    expect(f.unlocks()).toBe(1);
    expect(f.labels()).toEqual(["Don't bring", "Bring into Secrets"]);
  });

  // Intent: v0.8.25's ask card says why an Unlock left storage locked; a bring's card says the same.
  it("says why an Unlock left storage locked, and offers Unlock again", async () => {
    const f = fixture(undefined, { refused: "cancelled" });
    f.custody.state = "locked";
    await f.brings.commandFor("task-a").bring(bring("b"));
    await f.press(SECRET_ASK_CARD_WORDS.unlock);
    expect(f.unlocks()).toBe(1);
    expect(f.cards.at(-1)?.body).toContain(STILL_LOCKED_WORDS.cancelled());
    expect(f.labels()).toEqual(["Don't bring", SECRET_ASK_CARD_WORDS.unlock]);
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

  it("from a computer that runs work, an unreadable store answers the words in a shape that computer parses", async () => {
    const f = fixture();
    f.custody.state = "unavailable";
    const answer = await f.brings.elsewhere(
      "task-a",
      { id: "work-mac", label: "Build Mac" },
      {
        op: "bring",
        id: "b",
        reason: "Move the keys",
        from: { tool: "Automic Vault", reads: "env0", secrets: [{ name: "TOKEN" }] },
        source: {
          kind: "run",
          program: { path: "/usr/bin/env", sha256: "0".repeat(64) },
          argv: ["env", "-0"],
          folder: "/",
        },
      },
    );
    expect(placedSecretBringAnswerSchema.parse(answer)).toEqual({
      bring: { bring: "b", state: "unavailable", help: SECRETS_STORAGE_WORDS.keyUnreadable },
    });
  });

  it("where nothing can unlock a locked store the card keeps Bring and says so, and a press after an unlock elsewhere shows a kept name as a replacement before it brings", async () => {
    const f = fixture(undefined, { unlockable: false });
    // A secret already kept under the name and place the bring will offer.
    await f.settings.put({
      ref: "kept-token",
      label: "TOKEN",
      value: "stand-in-old",
      expectedVersion: 0,
      expectedRevision: null,
      environment: "Staging",
    });
    f.custody.state = "locked";
    const request: SecretBringRequest = {
      id: "b",
      reason: "Move the staging keys",
      from: {
        tool: "Automic Vault",
        source: { run: ["/usr/bin/printf", "TOKEN=stand-in-new\\0"] },
        reads: "env0",
        secrets: [{ name: "TOKEN", place: "Staging" }],
      },
    };
    await f.brings.commandFor("task-a").bring(request);
    expect(f.labels()).toEqual(["Don't bring", "Bring into Secrets"]);
    expect(f.cards.at(-1)?.body).toContain(SECRET_ASK_CARD_WORDS.noScreen(HOME.The));
    const first = f.offerOf();
    expect(first.rows.map((row) => [row.name, row.ticked, row.replaces])).toEqual([
      ["TOKEN", true, undefined],
    ]);
    // Unlocked from Settings; the first press reads the kept names and raises the card again.
    f.custody.state = "open";
    expect(await f.brings.bringInto({ pass: first.pass, picked: ["s1"] })).toEqual({
      brought: false,
      words: "",
    });
    const second = f.offerOf();
    expect(second.rows.map((row) => [row.name, row.ticked, row.replaces?.ref])).toEqual([
      ["TOKEN", false, "kept-token"],
    ]);
    expect(await f.brings.bringInto({ pass: second.pass, picked: ["s1"] })).toEqual({
      brought: true,
    });
    const kept = (await f.command.list()).filter((one) => one.label === "TOKEN");
    expect(kept.map((one) => [one.ref, one.version])).toEqual([["kept-token", "2"]]);
  });

  it("where nothing can unlock a locked store, one press brings once it is unlocked elsewhere when no name is kept", async () => {
    const f = fixture(undefined, { unlockable: false });
    f.custody.state = "locked";
    await f.brings.commandFor("task-a").bring({
      id: "b",
      reason: "Move the staging keys",
      from: {
        tool: "Automic Vault",
        source: { run: ["/usr/bin/printf", "TOKEN=stand-in-new\\0"] },
        reads: "env0",
        secrets: [{ name: "TOKEN", place: "Staging" }],
      },
    });
    f.custody.state = "open";
    const { pass } = f.offerOf();
    expect(await f.brings.bringInto({ pass, picked: ["s1"] })).toEqual({ brought: true });
    expect((await f.command.list()).map((one) => one.label)).toEqual(["TOKEN"]);
  });

  it("where nothing can unlock a locked store, Read it after an unlock elsewhere keeps a value that cannot be kept unticked, and one press brings the rest", async () => {
    const f = fixture(undefined, { unlockable: false });
    const env = join(scratchDir("secret-storage-state-env-"), ".env");
    writeFileSync(env, "EMPTY=\nTOKEN=stand-in-new\n");
    f.custody.state = "locked";
    await f.brings.commandFor("task-a").bring({
      id: "b",
      reason: "Move the staging keys",
      from: { tool: ".env file", source: { file: env }, reads: "lines" },
    });
    f.custody.state = "open";
    await f.press("Read it");
    const { pass, rows } = f.offerOf();
    expect(rows.map((row) => [row.name, row.ticked, row.cannot !== undefined])).toEqual([
      ["EMPTY", false, true],
      ["TOKEN", true, false],
    ]);
    expect(await f.brings.bringInto({ pass, picked: ["s2"] })).toEqual({ brought: true });
  });

  it("an Unlock that meets a store still opening keeps the card and says so, never key-unreadable", async () => {
    vi.useFakeTimers();
    let hang = false;
    const f = fixture(() => (hang ? new Promise<ProtectedSecrets>(() => {}) : undefined));
    f.custody.state = "locked";
    await f.brings.commandFor("task-a").bring(bring("b"));
    // The unlock prompt lets go of the owner, and the next open never answers.
    hang = true;
    const pressed = f.press(SECRET_ASK_CARD_WORDS.unlock);
    await vi.advanceTimersByTimeAsync(STORAGE_OPENING_MS);
    await pressed;
    expect(f.labels()).toEqual(["Don't bring", SECRET_ASK_CARD_WORDS.unlock]);
    expect(f.cards.at(-1)?.body).toContain(SECRETS_STORAGE_WORDS.opening);
    expect(f.brings.commandFor("task-a").bringStatus?.("b")).toEqual({
      bring: "b",
      state: "waiting",
    });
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
    expect(card.body.split(SECRET_ASK_CARD_WORDS.unreadable(false).title)).toHaveLength(2);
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
    expect(
      await f.settings.keep({ pass, values: [{ field: "s1", value: "sk_invented" }] }),
    ).toEqual({ kept: false, words: SECRET_ASK_CARD_WORDS.notSaved });
    expect(f.labels()).toEqual([
      SECRET_ASK_CARD_WORDS.dontSave,
      SECRET_ASK_CARD_WORDS.unreadable(false).button,
    ]);
  });
});
