import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LOG_PASS_LIFE_MS } from "@shared/logLinks";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { LogPasses } from "./passes";
import { LOG_LINKS_FILE, LogLinkStore } from "./store";

// Intent: the captain's ask that nobody make or copy a log link by hand, with the spec's rule that
// no key leaves its device: the address a browser is handed carries a pass that works once.
function setup(page: string | null = "desk:47624") {
  const dir = scratchDir("log-passes-");
  const clock = { now: 1_000 };
  const links = new LogLinkStore(dir, () => clock.now);
  const waits: (() => void)[] = [];
  const passes = new LogPasses({
    links,
    page: () => page,
    now: () => clock.now,
    wait: (_ms, then) => void waits.push(then),
  });
  const runOut = () => {
    for (const then of waits.splice(0)) then();
  };
  return { dir, clock, links, passes, runOut };
}
const passIn = (address = "") => address.split("#open=")[1] ?? "";

describe("LogPasses", () => {
  it("swaps a pass once for a link that opens the log, named for its device", () => {
    const { links, passes } = setup();
    const address = passes.make({ id: "mb-1", name: "MacBook" })?.address;
    expect(address).toMatch(/^http:\/\/desk:47624\/log#open=[A-Za-z0-9_-]{32}$/);
    expect(links.view().links).toEqual([]);
    const swapped = passes.swap(passIn(address));
    expect(links.open(swapped?.key ?? "")).not.toBeNull();
    expect(links.view().links.map((link) => link.name)).toEqual(["MacBook"]);
    expect(passes.swap(passIn(address))).toBeNull();
    expect(links.view().links).toHaveLength(1);
  });

  it("gives a pass that is no key, and keeps neither it nor the key on disk", () => {
    const { dir, links, passes } = setup();
    const pass = passIn(passes.make({ name: "Browser" })?.address);
    expect(links.open(pass)).toBeNull();
    const key = passes.swap(pass)?.key ?? "";
    const file = readFileSync(join(dir, LOG_LINKS_FILE), "utf8");
    expect(key).toHaveLength(32);
    expect(file).not.toContain(key);
    expect(file).not.toContain(pass);
  });

  it("refuses a guess, an ended pass and one past its life, and makes no link for any", () => {
    const { clock, links, passes } = setup();
    const ended = passes.make({ name: "Mac mini" });
    ended?.end();
    const late = passes.make({ name: "iPhone" });
    expect(passes.swap("x".repeat(32))).toBeNull();
    expect(passes.swap(passIn(ended?.address))).toBeNull();
    clock.now += LOG_PASS_LIFE_MS;
    expect(passes.swap(passIn(late?.address))).toBeNull();
    expect(links.view().links).toEqual([]);
  });

  it("makes none while the web view is off", () => {
    expect(setup(null).passes.make({ name: "MacBook" })).toBeNull();
  });

  it("answers taken when a browser swaps it, and ends one nobody swapped in time", async () => {
    const { passes, runOut } = setup();
    const opened = passes.make({ name: "MacBook" });
    const took = opened?.taken(20_000);
    passes.swap(passIn(opened?.address));
    expect(await took).toBe(true);

    const missed = passes.make({ name: "omarchy" });
    const waited = missed?.taken(20_000);
    runOut();
    expect(await waited).toBe(false);
    expect(passes.swap(passIn(missed?.address))).toBeNull();
  });
});
