/**
 * A connected program's refused press is asked of the captain on a card
 * (docs/connector.md, "Asking when a press is refused"), over the real card
 * gate and the real host operations. Source: FORK-667's approved plan, part 1:
 * "raise a host card ... Allow this kind, Allow everything, Not now".
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONNECTOR_ABILITIES, CONSENT_KINDS, type ConsentKind } from "@shared/connector";
import { englishOf } from "@shared/i18n/said";
import { afterEach, describe, expect, it } from "vitest";
import { fakeCrewmate, fakeCrewTimersEachTest, setup } from "../../../tests/helpers/crewHarness";
import { cardHolds } from "../connector/cardGate";
import { Connector, PRESS_CARD_PREFIX } from "../connector/connector";

fakeCrewTimersEachTest();

type Harness = ReturnType<typeof setup>;

const rpc = (name: string, args: unknown) =>
  JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name, arguments: args },
  });

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** The program `svc`, connected as an admin that holds `grants`, over one real core. */
async function connect(h: Harness, grants: ConsentKind[], dataDir?: string) {
  const dir = dataDir ?? mkdtempSync(join(tmpdir(), "infinitary-connector-ask-"));
  if (!dataDir) dirs.push(dir);
  const lines: string[] = [];
  const connector = new Connector({
    dataDir: dir,
    host: {
      note: () => ({}),
      holds: (card) => cardHolds({ cards: h.supervisor.cards, options: { tasks: h.tasks } }, card),
    },
    raiseCard: (card) => h.supervisor.cards.hostCards.raiseHostCard(card),
    withdrawCard: (id, why) => h.supervisor.cards.hostCards.withdrawHostCard(id, why),
    activity: (line) => lines.push(englishOf(line)),
  });
  h.supervisor.hostOps.setConnectorConsent({
    allow: (arg, answers) => connector.allow(arg, answers),
    decline: (arg) => connector.decline(arg),
  });
  connector.bind(async (channel, args) => {
    switch (channel) {
      case "inf:cards:list":
        return h.supervisor.cards.ended.stack();
      case "inf:cards:act": {
        const [card, action, source, value, submission] = args as [
          string,
          string,
          "chrome",
          never,
          never,
        ];
        return h.supervisor.cardActions.act(card, action, source, value, submission);
      }
      case "inf:cards:past":
        return h.supervisor.cards.past(args[0] as string) ?? null;
      case "inf:tasks:board":
        return { tasks: [] };
      default:
        throw new Error(`unstood channel ${channel}`);
    }
  });
  if (!connector.store.get("svc")) {
    await connector.handle("svc", JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }));
    connector.allow("svc", [
      { name: "abilities", values: [...CONNECTOR_ABILITIES], changed: true },
      { name: "grants", values: grants, changed: true },
    ]);
  }
  const call = async (name: string, args: unknown) => {
    const out = JSON.parse(await connector.handle("svc", rpc(name, args)));
    return (out.result ?? out.error) as { isError?: boolean; content: { text: string }[] };
  };
  return Object.assign(call, { connector, dir, lines });
}

const versionOf = (h: Harness, id: string) => {
  const card = h.supervisor.cards.get(id);
  return `${card?.offerId ?? ""}/${card?.lifecycleId ?? ""}`;
};

function raiseMerge(h: Harness, id: string) {
  h.supervisor.cards.hostCards.raiseHostCard({
    id,
    title: "A question the app asks",
    meta: "the app",
    body: "<p>Go ahead?</p>",
    actions: [{ id: "merge", label: "Merge", effect: { kind: "merge", after: "close" } }],
  });
}

const choose = (h: Harness, call: Awaited<ReturnType<typeof connect>>, card: string) =>
  call("choose", { card, version: versionOf(h, card), button: "merge" });

const pressCard = (h: Harness) => h.supervisor.cards.get(`${PRESS_CARD_PREFIX}svc`);
const captainPresses = (h: Harness, action: string) =>
  h.supervisor.cardActions.act(`${PRESS_CARD_PREFIX}svc`, action, "chrome");

describe("asking the captain when a connected program's press is refused", () => {
  it("raises one card naming the program, button, card and missing kind, and Allow this kind lets the next press through", async () => {
    const h = setup(fakeCrewmate());
    raiseMerge(h, "card-ship");
    const call = await connect(h, ["discard"]);
    call.connector.store.openChannel("svc", "chat-1");

    const refused = await choose(h, call, "card-ship");
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toContain("press again once they have allowed it");

    const card = pressCard(h);
    expect(card?.title).toContain("Merge");
    expect(card?.body).toContain("svc");
    expect(card?.body).toContain("card-ship");
    expect(card?.body).toContain("Merge");
    expect(
      card?.actions.map((one) => [one.id, one.default === true, one.declines === true]),
    ).toEqual([
      ["allow-kind", true, false],
      ["allow-everything", false, false],
      ["not-now", false, true],
    ]);
    // The refused press itself was never repeated.
    expect(h.supervisor.cards.get("card-ship")?.status).toBe("ready");

    await captainPresses(h, "allow-kind");
    expect(call.connector.store.get("svc")?.grants).toEqual(
      ["merge", "discard"].sort(
        (a, b) => CONSENT_KINDS.indexOf(a as never) - CONSENT_KINDS.indexOf(b as never),
      ),
    );
    expect(call.connector.store.get("svc")?.state).toBe("connected");
    expect(Object.keys(call.connector.store.get("svc")?.channels ?? {})).toEqual(["chat-1"]);
    expect(call.lines).toEqual(["Allowed svc to press Merge."]);

    const pressed = await choose(h, call, "card-ship");
    expect(pressed.isError, pressed.content[0]?.text).toBeUndefined();
    expect(h.supervisor.cards.get("card-ship")?.status).not.toBe("ready");
  });

  it("revises the one card for a later refusal and adds that refusal's kinds", async () => {
    const h = setup(fakeCrewmate());
    raiseMerge(h, "card-one");
    raiseMerge(h, "card-two");
    const call = await connect(h, []);

    await choose(h, call, "card-one");
    const first = pressCard(h);
    await choose(h, call, "card-two");
    const second = pressCard(h);

    expect(
      h.supervisor.cards.ended.stack().filter((one) => one.id.startsWith(PRESS_CARD_PREFIX)),
    ).toHaveLength(1);
    expect(first?.body).toContain("card-one");
    expect(second?.body).toContain("card-two");
    expect(second?.body).not.toContain("card-one");
  });

  it("Allow everything holds every ability and kind, later ones too, and keeps the ticks", async () => {
    const h = setup(fakeCrewmate());
    raiseMerge(h, "card-ship");
    const call = await connect(h, ["discard"]);
    await choose(h, call, "card-ship");

    await captainPresses(h, "allow-everything");

    const now = call.connector.store.get("svc");
    expect(now?.grants).toEqual([...CONSENT_KINDS]);
    expect(now?.abilities).toEqual([...CONNECTOR_ABILITIES]);
    expect(call.connector.store.ticked("svc")?.grants).toEqual(["discard"]);
    expect(call.lines).toEqual(["Allowed svc to do everything, kinds added later included."]);
    expect((await choose(h, call, "card-ship")).isError).toBeUndefined();
  });

  it("turns off with a cleared tick in Settings, and the ticks count again", async () => {
    const h = setup(fakeCrewmate());
    const call = await connect(h, ["discard"]);
    call.connector.allow("everything:svc");

    expect(call.connector.tick("svc", { grant: "merge", on: false })).toBe(true);

    const now = call.connector.store.get("svc");
    expect(now?.everything).toBeUndefined();
    expect(now?.grants).not.toContain("merge");
    expect(now?.grants).toContain("discard");
  });

  it("Not now changes nothing, and the same button on the same card does not ask again", async () => {
    const h = setup(fakeCrewmate());
    raiseMerge(h, "card-ship");
    raiseMerge(h, "card-other");
    const call = await connect(h, ["discard"]);
    await choose(h, call, "card-ship");

    await captainPresses(h, "not-now");
    expect(call.connector.store.get("svc")?.grants).toEqual(["discard"]);
    expect(call.lines).toEqual([]);

    await choose(h, call, "card-ship");
    expect(pressCard(h)).toBeUndefined();
    expect((await choose(h, call, "card-ship")).isError).toBe(true);

    await choose(h, call, "card-other");
    expect(pressCard(h)?.body).toContain("card-other");
  });

  it("keeps the answers across a restart", async () => {
    const h = setup(fakeCrewmate());
    raiseMerge(h, "card-ship");
    const call = await connect(h, []);
    await choose(h, call, "card-ship");
    await captainPresses(h, "not-now");
    await choose(h, call, "card-ship");
    expect(pressCard(h)).toBeUndefined();

    const again = await connect(h, [], call.dir);
    again.connector.allow("everything:svc");
    const restarted = await connect(h, [], call.dir);
    expect(restarted.connector.store.get("svc")?.grants).toEqual([...CONSENT_KINDS]);
    expect(restarted.connector.store.ticked("svc")?.grants).toEqual([]);
    expect((await choose(h, restarted, "card-ship")).isError).toBeUndefined();
  });

  it("raises no card for a program limited to one project", async () => {
    const h = setup(fakeCrewmate());
    raiseMerge(h, "card-ship");
    const call = await connect(h, []);
    call.connector.tick("svc", { project: "some-project" });

    await choose(h, call, "card-ship");

    expect(pressCard(h)).toBeUndefined();
  });

  it("never lets Allow everything cover a program limited to one project", async () => {
    const h = setup(fakeCrewmate());
    const call = await connect(h, []);
    call.connector.tick("svc", { project: "some-project" });

    call.connector.allow("everything:svc");

    expect(call.connector.store.get("svc")?.grants).toEqual([]);
  });

  it("adds Allow everything to the first Allow card, and it connects the program with every kind", async () => {
    const h = setup(fakeCrewmate());
    const call = await connect(h, []);
    const fresh = await connect(h, [], call.dir);
    await fresh.connector.handle(
      "newbie",
      JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    );
    const card = h.supervisor.cards.get("card-connector-newbie");
    expect(card?.actions.map((one) => one.id)).toEqual(["allow", "allow-everything", "not-now"]);

    fresh.connector.allow("everything:newbie");

    expect(fresh.connector.store.get("newbie")?.state).toBe("connected");
    expect(fresh.connector.store.get("newbie")?.grants).toEqual([...CONSENT_KINDS]);
  });

  // Source: the plan lists `task_button` stop and drop beside a card press.
  it.each([
    ["stop", ["stop"], "Stop task"],
    ["drop", ["danger"], "Drop task"],
  ] as const)("asks for a refused task_button %s too", async (button, kinds, label) => {
    const h = setup(fakeCrewmate());
    const call = await connect(h, []);

    const refused = await call("task_button", { key: "SHIP-1", button });

    expect(refused.isError).toBe(true);
    const card = pressCard(h);
    expect(card?.body).toContain(label);
    expect(card?.body).toContain("SHIP-1");
    await captainPresses(h, "allow-kind");
    expect(call.connector.store.get("svc")?.grants).toEqual(kinds);
  });

  it("keeps the field in the file for a restart and reads an edit that turns it on or off", async () => {
    const h = setup(fakeCrewmate());
    const call = await connect(h, ["merge"]);
    call.connector.allow("everything:svc");
    const file = join(call.dir, "connector", "connector.json");
    const kept = JSON.parse(readFileSync(file, "utf8")).services[0];
    expect(kept).toMatchObject({ everything: true, grants: ["merge"] });

    kept.everything = false;
    writeFileSync(file, JSON.stringify({ version: 1, services: [kept] }));
    expect(call.connector.store.get("svc")?.grants).toEqual(["merge"]);
  });
});
