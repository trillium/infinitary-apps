import { mkdir, readdir, readFile, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Card } from "@shared/cards";
import { SECRET_ASK_CARD_WORDS, secretKeepFields } from "@shared/secrets";
import { describe, expect, it, vi } from "vitest";
import { disposableCustody } from "../../../tests/helpers/disposableCustody";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { asAView, asAWebPage } from "../askedFromAView";
import { SecretAskBook, type SecretAskEnded } from "./asks";
import { askTemplate, envName } from "./askTemplate";
import {
  DROP_FILE_MAX_BYTES,
  dropValues,
  matchesMark,
  partialName,
  readDropFile,
} from "./dropRead";
import { ProtectedSecrets } from "./protected";
import { SecretsSettings } from "./settings";

// Intent: FORK-441's piece 2, the captain's third path: they answer a waiting
// Secrets ask with a credentials file; Infinitary reads it, fills the card,
// removes the file, and Save keeps it with no agent reading a value. The
// captain's "press-save" answer: a drop fills the card and Save keeps.
// Custody is the disposable stand-in; every value here is invented.
const TOKEN = "tok_invented_drop_value_441";
const KEY_BODY = "-----BEGIN PRIVATE KEY-----\ninvented-441-key-body\n-----END PRIVATE KEY-----\n";
type Raised = Omit<Card, "author" | "priority" | "status" | "createdAt">;

const wait = (check: () => boolean) =>
  new Promise<void>((done, fail) => {
    const started = Date.now();
    const tick = () => {
      if (check()) return done();
      if (Date.now() - started > 5000) return fail(new Error("Timed out."));
      setTimeout(tick, 20);
    };
    tick();
  });

async function folderOf(root: string) {
  const [name] = (await readdir(root)).filter((one) => !one.startsWith("."));
  if (!name) throw new Error("No drop folder was made.");
  return join(root, name);
}

function fixture(options: { asksFile?: string } = {}) {
  const custody = disposableCustody();
  const dir = scratchDir("secret-drop-");
  const dropRoot = join(scratchDir("secret-drop-root-"), "secrets-drop");
  const cards: Raised[] = [];
  const heard: SecretAskEnded[] = [];
  const make = () =>
    new SecretsSettings({
      open: (initialize) =>
        ProtectedSecrets.open({
          dir,
          custody,
          initialize,
          environment: () => ({}),
          now: () => 1000,
          authentication: { available: async () => true, confirm: async () => true },
        }),
      unlock: async () => {
        custody.state = "open";
        return true;
      },
      raise: (card) => {
        cards.push(card);
      },
      withdraw: () => {},
      changed: () => {},
      asked: (_task, ended) => {
        heard.push(ended);
      },
      dropRoot,
      ...(options.asksFile ? { asksFile: options.asksFile } : {}),
      now: () => 1000,
    });
  const settings = make();
  const press = async (label: string) => {
    const effect = cards.at(-1)?.actions.find((action) => action.label === label)?.effect;
    if (effect?.kind !== "host" || effect.op !== "secrets-decision" || !effect.arg)
      throw new Error("No trusted action with that label.");
    await settings.decide(effect.arg);
  };
  const keepOf = () => {
    const card = cards.at(-1);
    const keep = card && secretKeepFields({ ...card, author: "host" });
    if (!keep) throw new Error("The card asks for no secret.");
    return keep;
  };
  return { settings, make, custody, press, cards, heard, keepOf, dropRoot, dir };
}

const SECRETS = [
  { name: "Stripe key", scope: "Read charges" },
  { name: "Signing key", file: "AuthKey_*.p8" as const },
];

describe("dropped file parts", () => {
  it("skips dot files and partial downloads, and matches a file mark by its name", () => {
    expect(
      ["a.env", ".hidden", "k.p8.crdownload", "k.part", "x~", "k.download"].map(partialName),
    ).toEqual([false, true, true, true, true, true]);
    expect(matchesMark("AuthKey_*.p8", "AuthKey_ABC123.p8")).toBe(true);
    expect(matchesMark("AuthKey_*.p8", "AuthKey_ABC123.p8.bak")).toBe(false);
    expect(matchesMark("a.b", "axb")).toBe(false);
  });

  it("writes a template with names, places, scopes and file marks and no value", () => {
    const template = askTemplate({
      fields: [
        { id: "s1", name: "Stripe key", place: "Test", scope: "Read charges" },
        { id: "s2", name: "Signing key", place: "", file: "AuthKey_*.p8" },
      ],
    });
    expect(template).toContain("STRIPE_KEY=\n");
    expect(template).toContain("# Place: Test");
    expect(template).toContain("# Needs: Read charges");
    expect(template).toContain("AuthKey_*.p8");
    expect(template).not.toMatch(/STRIPE_KEY=\S/);
    expect(envName("9 lives")).toBe("SECRET_9_LIVES");
  });

  it("reads lines that name a waiting secret, the whole file for a file secret, and refuses a stranger's name", () => {
    const fields = [
      { id: "s1", name: "Stripe key", place: "", scope: "Read charges" },
      { id: "s2", name: "Signing key", place: "", file: "AuthKey_*.p8" as const },
    ];
    const lines = dropValues(Buffer.from(`STRIPE_KEY=${TOKEN}\nSIGNING_KEY=\n`), "t.env", fields);
    if (!("values" in lines)) throw new Error("Nothing was read.");
    expect([...lines.values.entries()].map(([id, value]) => [id, value.toString()])).toEqual([
      ["s1", TOKEN],
    ]);
    const whole = dropValues(Buffer.from(KEY_BODY), "AuthKey_X1.p8", fields);
    if (!("values" in whole)) throw new Error("Nothing was read.");
    expect(whole.values.get("s2")?.toString()).toBe(KEY_BODY);
    const extra = dropValues(Buffer.from(`STRIPE_KEY=${TOKEN}\nOTHER=x\n`), "t.env", fields);
    expect(extra).toMatchObject({ extra: ["OTHER"] });
    // Two waiting secrets and no mark that fits: it cannot tell which one the file is for.
    expect(dropValues(Buffer.from("plain"), "other.txt", fields)).toEqual({ refused: "which" });
    // A single waiting secret takes the one-line file.
    const one = dropValues(Buffer.from(`${TOKEN}\n`), "token.txt", [
      fields[0] as (typeof fields)[0],
    ]);
    if (!("values" in one)) throw new Error("Nothing was read.");
    expect(one.values.get("s1")?.toString()).toBe(TOKEN);
  });

  it("refuses a link, a folder and a file over 8 MiB, and reads a plain file whole", async () => {
    const dir = scratchDir("drop-read-");
    await writeFile(join(dir, "plain.env"), "A=1\n");
    await symlink(join(dir, "plain.env"), join(dir, "link.env"));
    await mkdir(join(dir, "folder"));
    await writeFile(join(dir, "big.bin"), Buffer.alloc(DROP_FILE_MAX_BYTES + 1, 97));
    const settle = async () => {};
    expect(await readDropFile(join(dir, "link.env"), { settle })).toEqual({ refused: "link" });
    expect(await readDropFile(join(dir, "folder"), { settle })).toEqual({ refused: "not-a-file" });
    expect(await readDropFile(join(dir, "big.bin"), { settle })).toEqual({ refused: "too-large" });
    expect(await readDropFile(join(dir, "missing"), { settle })).toEqual({ refused: "gone" });
    expect(
      await readDropFile(join(dir, "plain.env"), { owner: process.getuid?.() ?? 0, settle }),
    ).toEqual(Buffer.from("A=1\n"));
    const other = (process.getuid?.() ?? 0) + 1;
    expect(await readDropFile(join(dir, "plain.env"), { owner: other, settle })).toEqual({
      refused: "other-owner",
    });
  });

  it("refuses a file that changed while it settled", async () => {
    const dir = scratchDir("drop-read-");
    const file = join(dir, "t.env");
    await writeFile(file, "A=1\n");
    const read = await readDropFile(file, {
      settle: async () => {
        await writeFile(file, "A=12345\n");
      },
    });
    expect(read).toEqual({ refused: "changed" });
  });
});

describe("answering an ask with a dropped file", () => {
  it("fills the card from a file in the folder, removes it, and Save keeps it with a dropped use line", async () => {
    const f = fixture();
    expect(
      await f.settings.askToKeep("task-a", {
        id: "cred",
        reason: "Charge cards",
        secrets: SECRETS,
      }),
    ).toEqual({ ask: "cred", state: "waiting" });
    expect(f.keepOf().drop).toBe(true);
    expect(f.keepOf().template).toBe(true);
    // The folder exists only while the ask waits, at 0700.
    const folder = await folderOf(f.dropRoot);
    expect(((await stat(folder)).mode & 0o777).toString(8)).toBe("700");
    const first = f.keepOf();
    await writeFile(join(folder, "creds.env"), `STRIPE_KEY=${TOKEN}\n`);
    await wait(() => f.keepOf().fields.some((field) => field.filled));
    // The drop is gone from disk once its values are held; nothing is kept before Save.
    expect(await readdir(folder)).toEqual([]);
    expect(f.heard).toEqual([]);
    expect(f.keepOf().fields.map((field) => field.filled)).toEqual(["creds.env", undefined]);
    await writeFile(join(folder, "AuthKey_Q1.p8"), KEY_BODY);
    await wait(() => f.keepOf().fields.every((field) => field.filled));
    const keep = f.keepOf();
    expect(keep.pass).not.toBe(first.pass);
    expect(await f.settings.keep({ pass: keep.pass, values: [] })).toEqual({ kept: true });
    const ended = f.heard[0];
    expect(ended).toMatchObject({ state: "kept", from: "file" });
    const view = await f.settings.view();
    expect(view.history.map((item) => item.dropped).sort()).toEqual(["AuthKey_Q1.p8", "creds.env"]);
    // No value, length or digest reaches a card, the asker, the history or a file Secrets keeps.
    for (const seen of [f.cards, f.heard, view.history]) {
      expect(JSON.stringify(seen)).not.toContain(TOKEN);
      expect(JSON.stringify(seen)).not.toContain("invented-441");
    }
    for (const name of await readdir(f.dir, { recursive: true })) {
      const bytes = await readFile(join(f.dir, name)).catch(() => undefined);
      if (bytes) expect(bytes.includes(Buffer.from(TOKEN))).toBe(false);
    }
    // The folder goes with the ask.
    await vi.waitFor(async () => {
      await expect(stat(folder)).rejects.toThrow();
    });
  });

  it("takes nothing from a file that names a secret the card does not ask for, and leaves it", async () => {
    const f = fixture();
    await f.settings.askToKeep("task-a", { id: "cred", reason: "Charge cards", secrets: SECRETS });
    const pass = f.keepOf().pass;
    const folder = await folderOf(f.dropRoot);
    // Through the card's own request, as Choose file sends it.
    const src = join(scratchDir("drop-src-"), "extra.env");
    await writeFile(src, `STRIPE_KEY=${TOKEN}\nSURPRISE=1\n`);
    const answer = await f.settings.keepFile({ pass, path: src, name: "extra.env" });
    expect(answer).toEqual({ taken: false, words: SECRET_ASK_CARD_WORDS.dropExtra });
    expect((await readFile(src, "utf8")).includes(TOKEN)).toBe(true);
    expect(f.keepOf().fields.some((field) => field.filled)).toBe(false);
    expect(await readdir(folder)).toEqual([]);
  });

  it("fills a card from bytes sent by another computer's window, and its template carries no value", async () => {
    const f = fixture();
    await f.settings.askToKeep("task-a", {
      id: "cred",
      reason: "Charge cards",
      secrets: [SECRETS[0] as (typeof SECRETS)[0]],
    });
    const { pass } = f.keepOf();
    const template = await f.settings.keepFile({ pass, template: true });
    expect(template.template).toContain("STRIPE_KEY=");
    const sent = await f.settings.keepFile({
      pass,
      name: "token.txt",
      bytes: Buffer.from(`${TOKEN}\n`).toString("base64"),
    });
    expect(sent).toEqual({ taken: true });
    expect(await f.settings.keep({ pass: f.keepOf().pass, values: [] })).toEqual({ kept: true });
    expect(f.heard[0]).toMatchObject({ state: "kept", from: "file" });
  });

  // Intent: a phone gate run ends by itself once its part passed (FORK-1399). macOS can take ten
  // seconds to note the folder's exclusion, and an app or test home that closes first must not wait.
  it.runIf(process.platform === "darwin")(
    "leaves macOS to keep the folder out of backups without holding the process open",
    async () => {
      const held = () =>
        process
          .getActiveResourcesInfo()
          .filter((one) => one === "ProcessWrap" || one === "PipeWrap").length;
      const f = fixture();
      const before = held();
      await f.settings.askToKeep("task-a", {
        id: "cred",
        reason: "Charge cards",
        secrets: [{ name: "Stripe key" }],
      });
      expect(held()).toBe(before);
    },
  );

  it("refuses a pass a Save already spent", async () => {
    const f = fixture();
    await f.settings.askToKeep("task-a", {
      id: "cred",
      reason: "Charge cards",
      secrets: [SECRETS[0] as (typeof SECRETS)[0]],
    });
    const { pass } = f.keepOf();
    const only = f.keepOf().fields[0];
    if (!only) throw new Error("The card lost a field.");
    expect(await f.settings.keep({ pass, values: [{ field: only.id, value: TOKEN }] })).toEqual({
      kept: true,
    });
    const answer = await f.settings.keepFile({ pass, template: true });
    expect(answer).toEqual({ taken: false, words: SECRET_ASK_CARD_WORDS.gone });
  });

  it("replaces a held value when another file is dropped for the same secret, and Save records the newer file", async () => {
    const f = fixture();
    await f.settings.askToKeep("task-a", {
      id: "cred",
      reason: "Charge cards",
      secrets: [SECRETS[0] as (typeof SECRETS)[0]],
    });
    const send = (name: string, text: string) =>
      f.settings.keepFile({
        pass: f.keepOf().pass,
        name,
        bytes: Buffer.from(text).toString("base64"),
      });
    expect(await send("old.env", `STRIPE_KEY=${TOKEN}_old\n`)).toEqual({ taken: true });
    expect(await send("new.env", `STRIPE_KEY=${TOKEN}_new\n`)).toEqual({ taken: true });
    expect(f.keepOf().fields[0]?.filled).toBe("new.env");
    expect(await f.settings.keep({ pass: f.keepOf().pass, values: [] })).toEqual({ kept: true });
    expect((await f.settings.view()).history.map((item) => item.dropped)).toEqual(["new.env"]);
  });

  it("records a value typed over a dropped file as typed, not kept from the file", async () => {
    const f = fixture();
    await f.settings.askToKeep("task-a", { id: "cred", reason: "Charge cards", secrets: SECRETS });
    await f.settings.keepFile({
      pass: f.keepOf().pass,
      name: "creds.env",
      bytes: Buffer.from(`STRIPE_KEY=${TOKEN}\n`).toString("base64"),
    });
    const keep = f.keepOf();
    const [stripe, signing] = keep.fields;
    if (!stripe || !signing) throw new Error("The card lost a field.");
    expect(
      await f.settings.keep({
        pass: keep.pass,
        values: [
          { field: stripe.id, value: "typed-over-441" },
          { field: signing.id, value: "typed-signing-441" },
        ],
      }),
    ).toEqual({ kept: true });
    expect((await f.settings.view()).history.some((item) => item.dropped)).toBe(false);
    expect(f.heard[0]).toMatchObject({ state: "kept" });
    expect(f.heard[0]).not.toMatchObject({ from: "file" });
  });

  it("sends a whole file to a secret still waiting, even when the other was filled from a template", () => {
    const fields = [
      { id: "s1", name: "Stripe key", place: "" },
      { id: "s2", name: "Webhook secret", place: "" },
    ];
    const whole = dropValues(Buffer.from(`${TOKEN}\n`), "token.txt", fields, new Set(["s1"]));
    if (!("values" in whole)) throw new Error("Nothing was read.");
    expect([...whole.values.entries()].map(([id, value]) => [id, value.toString()])).toEqual([
      ["s2", TOKEN],
    ]);
    // Neither held and two waiting: it cannot tell which one the file is for.
    expect(dropValues(Buffer.from(`${TOKEN}\n`), "token.txt", fields)).toEqual({
      refused: "which",
    });
  });

  it("leaves a file in its folder while storage is locked and reads it once Unlock opens it", async () => {
    const f = fixture();
    await f.settings.put({
      ref: "webhook",
      label: "Webhook secret",
      value: "whsec_invented",
      expectedVersion: 0,
      expectedRevision: null,
      environment: "",
    });
    f.custody.state = "locked";
    await f.settings.askToKeep("task-a", {
      id: "cred",
      reason: "Charge cards",
      secrets: [SECRETS[0] as (typeof SECRETS)[0]],
    });
    const folder = await folderOf(f.dropRoot);
    await writeFile(join(folder, "creds.env"), `STRIPE_KEY=${TOKEN}\n`);
    await new Promise((done) => setTimeout(done, 800));
    expect(await readdir(folder)).toEqual(["creds.env"]);
    await f.press(SECRET_ASK_CARD_WORDS.unlock);
    await wait(() => f.keepOf().fields.some((field) => field.filled));
    expect(await readdir(folder)).toEqual([]);
  });

  it("reads a file dropped while the key could not be read once Check again finds storage open", async () => {
    const f = fixture();
    await f.settings.put({
      ref: "webhook",
      label: "Webhook secret",
      value: "whsec_invented",
      expectedVersion: 0,
      expectedRevision: null,
      environment: "",
    });
    f.custody.state = "unavailable";
    await f.settings.askToKeep("task-a", {
      id: "cred",
      reason: "Charge cards",
      secrets: [SECRETS[0] as (typeof SECRETS)[0]],
    });
    const folder = await folderOf(f.dropRoot);
    await writeFile(join(folder, "creds.env"), `STRIPE_KEY=${TOKEN}\n`);
    await new Promise((done) => setTimeout(done, 800));
    expect(await readdir(folder)).toEqual(["creds.env"]);
    f.custody.state = "open";
    await f.press(SECRET_ASK_CARD_WORDS.unreadable(false).button);
    await wait(() => f.keepOf().fields.some((field) => field.filled));
    expect(await readdir(folder)).toEqual([]);
  });

  it("scans the folder once when an ask opens and reads a file left there while the app was closed", async () => {
    const f = fixture();
    const folder = join(
      f.dropRoot,
      SecretAskBook.key("task-a", "cred").replace(/[^A-Za-z0-9._-]/g, "_"),
    );
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "creds.env"), `STRIPE_KEY=${TOKEN}\n`);
    await f.settings.askToKeep("task-a", {
      id: "cred",
      reason: "Charge cards",
      secrets: [SECRETS[0] as (typeof SECRETS)[0]],
    });
    await wait(() => f.keepOf().fields.some((field) => field.filled));
    expect(await readdir(folder)).toEqual([]);
  });

  it("takes a drop while storage has never been set up, because Save sets it up", async () => {
    const f = fixture();
    await f.settings.askToKeep("task-a", {
      id: "cred",
      reason: "Charge cards",
      secrets: [SECRETS[0] as (typeof SECRETS)[0]],
    });
    const folder = await folderOf(f.dropRoot);
    expect(await readdir(f.dir)).toEqual([]);
    await writeFile(join(folder, "creds.env"), `STRIPE_KEY=${TOKEN}\n`);
    await wait(() => f.keepOf().fields.some((field) => field.filled));
    expect(await f.settings.keep({ pass: f.keepOf().pass, values: [] })).toEqual({ kept: true });
  });

  it("gives the same secret in two places two names in its template and reads both", () => {
    const fields = [
      { id: "s1", name: "Stripe key", place: "Test" },
      { id: "s2", name: "Stripe key", place: "Live" },
    ];
    const template = askTemplate({ fields });
    expect(template).toContain("STRIPE_KEY_TEST=\n");
    expect(template).toContain("STRIPE_KEY_LIVE=\n");
    const read = dropValues(
      Buffer.from("STRIPE_KEY_TEST=a1\nSTRIPE_KEY_LIVE=b2\n"),
      "t.env",
      fields,
    );
    if (!("values" in read)) throw new Error("Nothing was read.");
    expect([...read.values.entries()].map(([id, value]) => [id, value.toString()])).toEqual([
      ["s1", "a1"],
      ["s2", "b2"],
    ]);
  });

  it("never reads or shows a path for a window on another computer", async () => {
    const f = fixture();
    await f.settings.askToKeep("task-a", { id: "cred", reason: "Charge cards", secrets: SECRETS });
    const { pass } = f.keepOf();
    const src = join(scratchDir("drop-src-"), "own.env");
    await writeFile(src, `STRIPE_KEY=${TOKEN}\n`);
    const refused = { taken: false, words: SECRET_ASK_CARD_WORDS.dropRefused("not-a-file") };
    expect(
      await asAView(() => f.settings.keepFile({ pass, path: src, name: "own.env" }), {
        view: "other-mac",
      }),
    ).toEqual(refused);
    expect(
      await asAView(() => f.settings.keepFile({ pass, show: true }), { view: "other-mac" }),
    ).toEqual(refused);
    // A web page takes no file at all: no path, no bytes, no folder.
    for (const input of [
      { pass, path: src, name: "own.env" },
      { pass, show: true as const },
      { pass, name: "own.env", bytes: Buffer.from(`STRIPE_KEY=${TOKEN}\n`).toString("base64") },
    ])
      expect(await asAWebPage(() => f.settings.keepFile(input))).toEqual(refused);
    expect(f.keepOf().fields.some((field) => field.filled)).toBe(false);
    expect((await readFile(src, "utf8")).includes(TOKEN)).toBe(true);
    // This computer's own window is shown the folder to open.
    const own = await f.settings.keepFile({ pass, show: true });
    expect(own).toEqual({ taken: false, folder: await folderOf(f.dropRoot) });
  });
});
