import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONNECTOR_ABILITIES, CONSENT_KINDS } from "@shared/connector";
import { englishOf } from "@shared/i18n/said";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asTheConnector } from "../askedFromTheCommand";
import { Connector } from "./connector";

/**
 * docs/connector.md, "Allow everything" and "What changes a permission": the switch is one more tick of
 * `inf:connector:allowed`, and every change of an ability, a consent or the switch, whoever makes it,
 * writes one Activity line naming the program and the permission (FORK-667's approved plan, part 2).
 */

let dir: string;
let lines: string[];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "infinitary-connector-everything-"));
  lines = [];
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function open(): Connector {
  const connector = new Connector({
    dataDir: dir,
    host: { note: () => ({}), holds: () => new Map() },
    raiseCard: () => {},
    withdrawCard: () => {},
    activity: (line) => lines.push(englishOf(line)),
  });
  connector.store.ensure("duet", { abilities: ["read"], grants: [] });
  connector.store.allow("duet", ["read", "talk"], ["merge"]);
  return connector;
}

describe("the Allow everything switch", () => {
  it("covers every ability and consent while on, and the earlier ticks come back when off", () => {
    const connector = open();

    expect(connector.tick("duet", { everything: true })).toBe(true);
    const view = connector.store.views()[0];
    expect(view?.everything).toBe(true);
    expect(view?.grants).toEqual([...CONSENT_KINDS]);
    expect(view?.abilities).toEqual([...CONNECTOR_ABILITIES]);

    expect(connector.tick("duet", { everything: false })).toBe(true);
    const back = connector.store.views()[0];
    expect(back).not.toHaveProperty("everything");
    expect(back?.grants).toEqual(["merge"]);
    expect(back?.abilities).toEqual(["read", "talk"]);
    expect(lines).toEqual([
      "Allowed duet to do everything, kinds added later included",
      "Ended Allow everything for duet; its own ticks count again",
    ]);
  });

  it("is refused for a program that is not connected or is limited to one project, and writes nothing", () => {
    const connector = open();
    expect(connector.tick("nobody", { everything: true })).toBe(false);
    connector.store.tick("duet", { project: "repo-1" });
    lines.length = 0;
    expect(connector.tick("duet", { everything: true })).toBe(false);
    expect(lines).toEqual([]);
  });

  it("writes no line for turning it off when it was not on", () => {
    const connector = open();
    expect(connector.tick("duet", { everything: false })).toBe(true);
    expect(lines).toEqual([]);
  });
});

describe("one Activity line for each change of an ability or a consent", () => {
  it("names the program and what a Settings tick gave or took away", () => {
    const connector = open();
    connector.tick("duet", { grant: "discard", on: true });
    connector.tick("duet", { ability: "talk", on: false });
    expect(lines).toEqual([
      "Gave duet: Discard a task",
      "Took from duet: Talk to your first mate and your crew",
    ]);
  });

  it("writes one line for an admin's change that gives and takes away, and none for a change that changes nothing", () => {
    const connector = open();
    connector.tick("duet", { add: ["browser"], remove: ["merge"] });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^Gave duet: .*\. Took from it: /);
    connector.tick("duet", { add: ["browser"], remove: [] });
    expect(lines).toHaveLength(1);
  });

  it("writes none for a change a program without the connector consent tries", () => {
    const connector = open();
    expect(() =>
      asTheConnector(
        "other",
        () => false,
        () => connector.tick("duet", { add: ["merge"], remove: [] }),
      ),
    ).toThrow(/holds no connector grant/);
    expect(lines).toEqual([]);
  });

  it("writes the end of Allow everything beside the line for a kept tick taken away while it is on", () => {
    const connector = open();
    connector.tick("duet", { everything: true });
    lines.length = 0;
    connector.tick("duet", { grant: "merge", on: false });
    expect(lines).toEqual([
      "Ended Allow everything for duet; its own ticks count again",
      "Took from duet: Merge",
    ]);
  });

  it("names everything a project limit takes from a program held through the switch, with no Gave line and no ending line", () => {
    const connector = open();
    connector.tick("duet", { everything: true });
    lines.length = 0;
    connector.tick("duet", { project: "repo-1" });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^Took from duet: .*Merge/);
    expect(lines[0]).toContain("Hand over a task's browser");
    expect(lines[0]).not.toMatch(/Gave|count again/);
  });

  it("writes a Took line for a limit when the kept ticks are exactly read and answer", () => {
    const connector = open();
    connector.store.allow("duet", ["read", "answer"], []);
    connector.tick("duet", { everything: true });
    lines.length = 0;
    connector.tick("duet", { project: "repo-1" });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^Took from duet: .*Merge/);
  });
});
