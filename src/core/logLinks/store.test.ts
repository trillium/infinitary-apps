import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { changeLogLinks } from "./change";
import { LOG_LINKS_FILE, LogLinkStore } from "./store";

// Intent: FORK-732's spec: the store keeps only a digest of a 192-bit key, an ended link reads nothing, links survive a restart.
describe("LogLinkStore", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "log-links-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("keeps the digest of the key and never the key, in a file only its owner reads", () => {
    const store = new LogLinkStore(dir);
    const { key } = store.make("MacBook");
    const text = readFileSync(join(dir, LOG_LINKS_FILE), "utf8");
    expect(key).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(text).not.toContain(key);
    expect(text).toContain(createHash("sha256").update(key).digest("hex"));
    expect(statSync(join(dir, LOG_LINKS_FILE)).mode & 0o777).toBe(0o600);
  });

  it("opens only the key it made, and nothing after the link ends", () => {
    const store = new LogLinkStore(dir);
    const { id, key } = store.make("iPhone");
    expect(store.open(key)?.id).toBe(id);
    expect(store.open(`${key.slice(0, -1)}${key.endsWith("A") ? "B" : "A"}`)).toBeNull();
    expect(store.open("")).toBeNull();
    expect(store.end(id)).toBe(true);
    expect(store.open(key)).toBeNull();
    expect(store.end(id)).toBe(false);
  });

  it("cuts a device name to 40 characters, refuses an empty one, and lists no key", () => {
    const store = new LogLinkStore(dir);
    store.make("x".repeat(60));
    expect(() => store.make("   ")).toThrow();
    const view = store.view();
    expect(view.links).toHaveLength(1);
    expect(view.links[0]?.name).toHaveLength(40);
    expect(Object.keys(view.links[0] ?? {}).sort()).toEqual(["id", "lastRead", "made", "name"]);
  });

  // Intent: the captain's ask to open the log on each device: opening it there again leaves one link for it, not a pile.
  it("replaces a device's own earlier link, and no link of another device or one made by hand", () => {
    const store = new LogLinkStore(dir);
    const byHand = store.make("MacBook");
    const first = store.make("MacBook", "mb-1");
    const other = store.make("Mac mini", "mini-7");
    const second = new LogLinkStore(dir).make("MacBook", "mb-1");
    const after = new LogLinkStore(dir);
    expect(after.open(first.key)).toBeNull();
    for (const kept of [byHand, other, second]) expect(after.open(kept.key)?.id).toBe(kept.id);
    expect(Object.keys(after.view().links[0] ?? {}).sort()).toEqual([
      "id",
      "lastRead",
      "made",
      "name",
    ]);
  });

  it("keeps its links across a restart and records the first read at once", () => {
    let at = 1_000;
    const first = new LogLinkStore(dir, () => at);
    const { key } = first.make("omarchy");
    expect(first.view().links[0]?.lastRead).toBeNull();
    at = 5_000;
    first.open(key);
    const second = new LogLinkStore(dir, () => at);
    expect(second.view().links[0]).toMatchObject({ name: "omarchy", made: 1_000, lastRead: 5_000 });
    expect(second.open(key)).not.toBeNull();
  });

  describe("changeLogLinks", () => {
    // FORK-794's finding: a link made from any window must open on the computer that keeps it.
    it("answers the whole address from the keeping computer's own web view, once, and lists no key", () => {
      const store = new LogLinkStore(dir);
      const made = changeLogLinks(store, "ultra:47624", { make: { name: "MacBook" } });
      expect(made.link).toMatch(/^http:\/\/ultra:47624\/log#key=[A-Za-z0-9_-]{32}$/);
      expect(made.view.page).toBe("ultra:47624");
      expect(JSON.stringify(made.view)).not.toContain(made.link?.split("=")[1] ?? "?");
      const ended = changeLogLinks(store, "ultra:47624", {
        end: { id: made.view.links[0]?.id ?? "" },
      });
      expect(ended).toMatchObject({ link: null, view: { links: [] } });
    });

    it("makes no link while the web view is off", () => {
      const store = new LogLinkStore(dir);
      expect(() => changeLogLinks(store, null, { make: { name: "iPhone" } })).toThrow();
      expect(store.view().links).toEqual([]);
    });
  });

  describe("a failed write", () => {
    it("lists no link nobody holds", () => {
      const store = new LogLinkStore(join(dir, "missing-parent", "file-in-the-way"));
      writeFileSync(join(dir, "missing-parent"), "not a folder");
      expect(() => store.make("iPhone")).toThrow();
      expect(store.view().links).toEqual([]);
    });
  });
});
