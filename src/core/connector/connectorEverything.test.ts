import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
    reviseCard: () => {},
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

/**
 * The task's goal: "every grant that an edit of connector.json gives or takes
 * shows as one Activity line naming the program and the permission", one made
 * while the app was closed included (docs/connector.md, "Writing a grant into
 * the file").
 */
describe("an edit of the file", () => {
  const file = () => join(dir, "connector", "connector.json");
  type Row = {
    name: string;
    state: string;
    abilities?: string[];
    grants?: string[];
    everything?: boolean;
    project?: string;
  };
  const edit = (change: (services: Row[]) => void) => {
    const kept = JSON.parse(readFileSync(file(), "utf8"));
    change(kept.services);
    writeFileSync(file(), JSON.stringify(kept, null, 2));
  };
  const duet = (services: Row[]) => services.find((one) => one.name === "duet") as Row;
  const restart = () =>
    new Connector({
      dataDir: dir,
      host: { note: () => ({}), holds: () => new Map() },
      raiseCard: () => {},
      reviseCard: () => {},
      withdrawCard: () => {},
      activity: (line) => lines.push(englishOf(line)),
    });

  const cases: [string, (row: Row) => void, string[]][] = [
    ["a consent given", (row) => row.grants?.push("discard"), ["Gave duet: Discard a task"]],
    ["a consent taken", (row) => Object.assign(row, { grants: [] }), ["Took from duet: Merge"]],
    [
      "one given and one taken",
      (row) => Object.assign(row, { grants: ["discard"] }),
      ["Gave duet: Discard a task. Took from it: Merge"],
    ],
    [
      "Allow everything",
      (row) => Object.assign(row, { everything: true }),
      ["Allowed duet to do everything, kinds added later included"],
    ],
    [
      "a disconnection",
      (row) => Object.assign(row, { state: "refused" }),
      [
        "Took from duet: Read your cards, tasks and conversation, Talk to your first mate and your crew and Merge",
      ],
    ],
    [
      "a project limit",
      (row) => Object.assign(row, { project: "repo-1", clientAbilities: ["read"] }),
      ["Took from duet: Talk to your first mate and your crew and Merge"],
    ],
  ];

  it.each(cases)("writes one line for %s, however often it is read", (_name, change, said) => {
    const connector = open();
    edit((services) => change(duet(services)));

    connector.store.views();
    connector.store.views();
    connector.store.used("duet");

    expect(lines).toEqual(said);
  });

  it.each(cases)("writes that line at the next start for %s", (_name, change, said) => {
    open();
    edit((services) => change(duet(services)));

    restart();
    restart();

    expect(lines).toEqual(said);
  });

  it("says Allow everything ended, when the file no longer has it on", () => {
    open().tick("duet", { everything: true });
    lines.length = 0;
    edit((services) => delete duet(services).everything);

    restart();

    expect(lines).toEqual(["Ended Allow everything for duet; its own ticks count again"]);
  });

  const every =
    "Took from duet: Read your cards, tasks and conversation, Drop notes in the inbox, Talk to your first mate and your crew";

  it.each([
    ["disconnects it", (rows: Row[]) => Object.assign(duet(rows), { state: "refused" })],
    ["removes it", (rows: Row[]) => rows.splice(0)],
  ])("names everything lost when an edit %s with Allow everything on", (_name, change) => {
    open().tick("duet", { everything: true });
    lines.length = 0;
    edit(change);

    restart();

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(every);
    expect(lines[0]).toContain("Merge");
    expect(lines[0]).toContain("Discard a task");
  });

  it("names everything lost when a running app reads a disconnection with Allow everything on", () => {
    const connector = open();
    connector.tick("duet", { everything: true });
    lines.length = 0;
    edit((services) => Object.assign(duet(services), { state: "refused" }));

    connector.store.views();

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("Discard a task");
  });

  it("names nothing taken for a kept tick dropped while Allow everything stays on", () => {
    const connector = open();
    connector.tick("duet", { everything: true });
    lines.length = 0;
    edit((services) => Object.assign(duet(services), { grants: [] }));

    connector.store.views();

    expect(lines).toEqual([]);
  });

  it("names what a program is given back when an edit reconnects it", () => {
    const connector = open();
    connector.store.refuse("duet");
    edit((services) => Object.assign(duet(services), { state: "connected" }));

    connector.store.views();

    expect(lines).toEqual([
      "Gave duet: Read your cards, tasks and conversation, Talk to your first mate and your crew and Merge",
    ]);
  });

  it("tells only what a mend of an unreadable file changed", () => {
    open();
    const whole = readFileSync(file(), "utf8");
    writeFileSync(file(), whole.slice(0, whole.length / 2));
    const connector = restart();
    writeFileSync(file(), whole);
    edit((services) => duet(services).grants?.push("discard"));

    connector.store.views();

    expect(lines).toEqual(["Gave duet: Discard a task"]);
  });

  it("starts and answers although the record cannot be written", () => {
    open();
    edit((services) => Object.assign(duet(services), { grants: [] }));
    // A folder where the store writes its temporary file makes every write fail.
    mkdirSync(`${file()}.${process.pid}.tmp`);

    const connector = restart();
    edit((services) => Object.assign(duet(services), { grants: ["discard"] }));

    expect(connector.store.views()[0]?.grants).toEqual(["discard"]);
    expect(lines).toEqual(["Took from duet: Merge", "Gave duet: Discard a task"]);
  });

  it("names what a program new to the app was let in with", () => {
    const connector = open();
    edit((services) =>
      services.push({ name: "scribe", state: "connected", abilities: ["read"], grants: ["merge"] }),
    );

    connector.store.views();

    expect(lines).toEqual(["Gave scribe: Read your cards, tasks and conversation and Merge"]);
  });

  it("names what a program held when it is removed while the app is closed", () => {
    open();
    edit((services) => services.splice(0));

    restart();

    expect(lines).toEqual([
      "Took from duet: Read your cards, tasks and conversation, Talk to your first mate and your crew and Merge",
    ]);
  });

  it("writes no line at a start that follows only the app's own changes", () => {
    const connector = open();
    connector.tick("duet", { grant: "discard", on: true });
    connector.store.allow("duet", ["read"], []);
    lines.length = 0;

    restart();

    expect(lines).toEqual([]);
  });

  it("takes a file from an earlier build as it stands, and tells edits from then on", () => {
    open();
    const kept = JSON.parse(readFileSync(file(), "utf8"));
    delete kept.recorded;
    writeFileSync(file(), JSON.stringify(kept));

    restart();
    expect(lines).toEqual([]);
    edit((services) => Object.assign(duet(services), { grants: [] }));
    restart();

    expect(lines).toEqual(["Took from duet: Merge"]);
  });
});
