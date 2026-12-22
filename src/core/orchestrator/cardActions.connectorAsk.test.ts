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
import { Connector, type ConnectorOptions, PRESS_CARD_PREFIX } from "../connector/connector";
import { ConnectorGrantRefused } from "../connector/grants";
import { CardChoiceUnavailableError } from "./cardActions";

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
async function connect(
  h: Harness,
  grants: ConsentKind[],
  dataDir?: string,
  admins?: ConnectorOptions["admins"],
) {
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
    reviseCard: (id, body) => h.supervisor.cards.reviseBody(id, body),
    withdrawCard: (id, why) => h.supervisor.cards.hostCards.withdrawHostCard(id, why),
    activity: (line) => lines.push(englishOf(line)),
    admins,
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

function raiseDiscard(h: Harness, id: string) {
  h.supervisor.cards.hostCards.raiseHostCard({
    id,
    title: "Drop the old draft",
    meta: "the app",
    body: "<p>Drop it?</p>",
    actions: [{ id: "drop", label: "Discard", effect: { kind: "settle", mode: "discard" } }],
  });
}

function raiseMerge(h: Harness, id: string) {
  h.supervisor.cards.hostCards.raiseHostCard({
    id,
    title: "Ship the harbour fix",
    meta: "the app",
    body: "<p>Go ahead?</p>",
    actions: [{ id: "merge", label: "Merge", effect: { kind: "merge", after: "close" } }],
  });
}

type Call = Awaited<ReturnType<typeof connect>>;
const choose = (h: Harness, call: Call, card: string, button = "merge") =>
  call("choose", { card, version: versionOf(h, card), button });

const pressCard = (h: Harness) => h.supervisor.cards.get(`${PRESS_CARD_PREFIX}svc`);
const captainPresses = (h: Harness, action: string) =>
  h.supervisor.cardActions.act(`${PRESS_CARD_PREFIX}svc`, action, "chrome");
/** The press card's button ids, which carry the ask they answer. */
const buttons = (h: Harness) => pressCard(h)?.actions.map((one) => one.id) ?? [];
const buttonOf = (h: Harness, prefix: string) =>
  buttons(h).find((id) => id.startsWith(prefix)) ?? `${prefix}missing`;

describe("asking the captain when a connected program's press is refused", () => {
  it("raises one card naming the program, button, the card's title and missing kind, and Allow this kind lets the next press through", async () => {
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
    expect(card?.body).toContain("Ship the harbour fix");
    expect(card?.body).not.toContain("card-ship");
    expect(
      card?.actions.map((one) => [
        one.id.replace(/-\d+$/, ""),
        one.default === true,
        one.declines === true,
      ]),
    ).toEqual([
      ["allow-kind", true, false],
      ["allow-everything", false, false],
      ["not-now", false, true],
    ]);
    // The refused press itself was never repeated.
    expect(h.supervisor.cards.get("card-ship")?.status).toBe("ready");

    await captainPresses(h, buttonOf(h, "allow-kind"));
    expect(call.connector.store.get("svc")?.grants).toEqual(["merge", "discard"]);
    expect(call.connector.store.get("svc")?.state).toBe("connected");
    expect(Object.keys(call.connector.store.get("svc")?.channels ?? {})).toEqual(["chat-1"]);
    expect(call.lines).toEqual(["Allowed svc to press Merge"]);

    const pressed = await choose(h, call, "card-ship");
    expect(pressed.isError, pressed.content[0]?.text).toBeUndefined();
    expect(h.supervisor.cards.get("card-ship")?.status).not.toBe("ready");
  });

  it("revises the one card for a later refusal, and an older window's click on it changes nothing", async () => {
    const h = setup(fakeCrewmate());
    raiseMerge(h, "card-one");
    raiseDiscard(h, "card-two");
    const call = await connect(h, []);

    await choose(h, call, "card-one");
    const older = buttons(h);
    await choose(h, call, "card-two", "drop");
    const newer = buttons(h);

    expect(pressCard(h)?.body).toContain("Drop the old draft");
    expect(pressCard(h)?.body).not.toContain("Ship the harbour fix");
    expect(newer).not.toEqual(older);

    for (const stale of [older[0], older[1], older[2]] as string[]) {
      expect(() => captainPresses(h, stale)).toThrow(CardChoiceUnavailableError);
    }
    expect(call.connector.store.get("svc")?.grants).toEqual([]);
    expect(call.lines).toEqual([]);

    // The same press refused again is the same ask: the card a window already shows stays good.
    await choose(h, call, "card-two", "drop");
    expect(buttons(h)).toEqual(newer);

    await captainPresses(h, buttonOf(h, "allow-kind"));
    expect(call.connector.store.get("svc")?.grants).toEqual(["discard"]);
  });

  it("answers Not now only for the ask the card showed", async () => {
    const h = setup(fakeCrewmate());
    raiseMerge(h, "card-one");
    raiseDiscard(h, "card-two");
    const call = await connect(h, []);
    await choose(h, call, "card-one");
    const older = buttonOf(h, "not-now");
    await choose(h, call, "card-two", "drop");

    expect(() => captainPresses(h, older)).toThrow(CardChoiceUnavailableError);
    // The newer press was not answered Not now, so it asks again.
    await choose(h, call, "card-two", "drop");
    expect(pressCard(h)?.body).toContain("Drop the old draft");
  });

  it("leaves the ask alone when the program presses its own card", async () => {
    const h = setup(fakeCrewmate());
    raiseMerge(h, "card-ship");
    const call = await connect(h, []);
    await choose(h, call, "card-ship");
    const before = pressCard(h);
    const ids = buttons(h);

    const own = await call("choose", {
      card: `${PRESS_CARD_PREFIX}svc`,
      version: versionOf(h, `${PRESS_CARD_PREFIX}svc`),
      button: buttonOf(h, "allow-everything"),
    });

    expect(own.isError).toBe(true);
    expect(buttons(h)).toEqual(ids);
    expect(pressCard(h)?.body).toBe(before?.body);
    expect(call.connector.store.get("svc")?.grants).toEqual([]);
  });

  it("the Settings switch accepts a press the program was refused, and refuses it again once the switch is off (FORK-667: the captain's complaint was the refused press)", async () => {
    const h = setup(fakeCrewmate());
    raiseMerge(h, "card-first");
    raiseMerge(h, "card-second");
    const call = await connect(h, ["discard"]);
    expect((await choose(h, call, "card-first")).isError).toBe(true);

    call.connector.tick("svc", { everything: true });
    const allowed = await choose(h, call, "card-first");
    expect(allowed.isError, allowed.content[0]?.text).toBeUndefined();

    call.connector.tick("svc", { everything: false });
    const again = await choose(h, call, "card-second");
    expect(again.isError).toBe(true);
    expect(again.content[0]?.text).toContain("holds no merge grant");
    expect(h.supervisor.cards.get("card-second")?.status).toBe("ready");
  });

  it("Allow everything holds every ability and kind, later ones too, and keeps the ticks", async () => {
    const h = setup(fakeCrewmate());
    raiseMerge(h, "card-ship");
    const call = await connect(h, ["discard"]);
    await choose(h, call, "card-ship");

    await captainPresses(h, buttonOf(h, "allow-everything"));

    const now = call.connector.store.get("svc");
    expect(now?.grants).toEqual([...CONSENT_KINDS]);
    expect(now?.abilities).toEqual([...CONNECTOR_ABILITIES]);
    expect(call.connector.store.ticked("svc")?.grants).toEqual(["discard"]);
    expect(call.lines).toEqual(["Allowed svc to do everything, kinds added later included"]);
    expect((await choose(h, call, "card-ship")).isError).toBeUndefined();
  });

  it("clearing one tick while Allow everything is on ends it and leaves the ticks kept before, less that one", async () => {
    const h = setup(fakeCrewmate());
    const call = await connect(h, ["discard", "browser"]);
    call.connector.allow("everything:svc");
    expect(call.connector.store.get("svc")?.grants).toEqual([...CONSENT_KINDS]);

    expect(call.connector.tick("svc", { grant: "discard", on: false })).toBe(true);

    const now = call.connector.store.get("svc");
    expect(now?.everything).toBeUndefined();
    expect(now?.grants).toEqual(["browser"]);
    expect(now?.abilities).toEqual([...CONNECTOR_ABILITIES]);
  });

  it("an admin taking a consent away ends Allow everything the same way, and adding one keeps it", async () => {
    const h = setup(fakeCrewmate());
    const call = await connect(h, ["discard", "browser"]);
    call.connector.allow("everything:svc");

    call.connector.tick("svc", { add: ["merge"], remove: [] });
    expect(call.connector.store.get("svc")?.everything).toBe(true);

    call.connector.tick("svc", { add: [], remove: ["browser"] });
    const now = call.connector.store.get("svc");
    expect(now?.everything).toBeUndefined();
    expect(now?.grants).toEqual(["merge", "discard"]);
  });

  it("Not now changes nothing, the same button on the same card does not ask again, and the refusal says so", async () => {
    const h = setup(fakeCrewmate());
    raiseMerge(h, "card-ship");
    raiseMerge(h, "card-other");
    const call = await connect(h, ["discard"]);
    await choose(h, call, "card-ship");

    await captainPresses(h, buttonOf(h, "not-now"));
    expect(call.connector.store.get("svc")?.grants).toEqual(["discard"]);
    expect(call.lines).toEqual([]);

    const again = await choose(h, call, "card-ship");
    expect(pressCard(h)).toBeUndefined();
    expect(again.isError).toBe(true);
    expect(again.content[0]?.text).toContain("answered Not now to this press");
    expect(again.content[0]?.text).not.toContain("asks the captain on a card");

    await choose(h, call, "card-other");
    expect(pressCard(h)?.body).toContain("Ship the harbour fix");
  });

  it("keeps Not now across a restart, so the declined button does not ask on the reopened store", async () => {
    const h = setup(fakeCrewmate());
    raiseMerge(h, "card-ship");
    const call = await connect(h, []);
    await choose(h, call, "card-ship");
    await captainPresses(h, buttonOf(h, "not-now"));

    const restarted = await connect(h, [], call.dir);
    const again = await choose(h, restarted, "card-ship");

    expect(again.isError).toBe(true);
    expect(again.content[0]?.text).toContain("answered Not now to this press");
    expect(pressCard(h)).toBeUndefined();
  });

  it("keeps Allow everything across a restart", async () => {
    const h = setup(fakeCrewmate());
    raiseMerge(h, "card-ship");
    const call = await connect(h, []);
    call.connector.allow("everything:svc");

    const restarted = await connect(h, [], call.dir);

    expect(restarted.connector.store.get("svc")?.grants).toEqual([...CONSENT_KINDS]);
    expect(restarted.connector.store.ticked("svc")?.grants).toEqual([]);
    expect((await choose(h, restarted, "card-ship")).isError).toBeUndefined();
  });

  it("takes the card down once what it asks for is ticked in Settings", async () => {
    const h = setup(fakeCrewmate());
    raiseMerge(h, "card-ship");
    const call = await connect(h, []);
    await choose(h, call, "card-ship");
    expect(pressCard(h)).toBeDefined();

    call.connector.tick("svc", { grant: "merge", on: true });

    expect(pressCard(h)).toBeUndefined();
  });

  // docs/connector.md, "Asking when a press is refused": "The card goes away when nothing it asks
  // for is missing or can be given", and while admin programs are off no click gives `connector`.
  it("takes down a card asking for the admin consent when admin programs turn off, and leaves one asking for another kind", async () => {
    const h = setup(fakeCrewmate());
    let on = true;
    const switchOf = {
      on: () => on,
      turn: (next: boolean) => {
        on = next;
      },
    };
    raiseMerge(h, "card-ship");
    const call = await connect(h, [], undefined, switchOf);
    await call.connector.handle(
      "kiosk",
      JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    );

    await choose(h, call, "card-ship");
    call.connector.turnAdmins(false);
    expect(call.connector.store.pressKinds("svc")).toEqual(["merge"]);
    expect(pressCard(h)).toBeDefined();

    call.connector.turnAdmins(true);
    await choose(h, call, "card-connector-kiosk", "allow");
    expect(call.connector.store.pressKinds("svc")).toEqual(["connector"]);
    call.connector.turnAdmins(false);
    expect(pressCard(h)).toBeUndefined();
    expect(call.connector.store.pressKinds("svc")).toEqual([]);

    // Not a Not now: the same press asks again once admin programs are on.
    call.connector.turnAdmins(true);
    await choose(h, call, "card-connector-kiosk", "allow");
    expect(pressCard(h)).toBeDefined();
    expect(call.connector.store.get("kiosk")?.state).toBe("pending");
  });

  it("takes the card down when the program is limited to one project, and when an edit of the file gives the kind", async () => {
    const h = setup(fakeCrewmate());
    raiseMerge(h, "card-ship");
    const call = await connect(h, []);
    await choose(h, call, "card-ship");
    call.connector.tick("svc", { project: "some-project" });
    expect(pressCard(h)).toBeUndefined();

    call.connector.tick("svc", { project: null });
    await choose(h, call, "card-ship");
    expect(pressCard(h)).toBeDefined();
    const file = join(call.dir, "connector", "connector.json");
    const kept = JSON.parse(readFileSync(file, "utf8"));
    kept.services[0].grants = ["merge"];
    writeFileSync(file, JSON.stringify(kept));
    call.connector.store.get("svc");
    expect(pressCard(h)).toBeUndefined();
  });

  it("raises no card, and says so, once the captain turned the card off for the program", async () => {
    const h = setup(fakeCrewmate());
    raiseMerge(h, "card-ship");
    const call = await connect(h, []);
    expect(call.connector.store.views()[0]?.asks).toBeUndefined();
    call.connector.tick("svc", { asks: false });
    expect(call.connector.store.views()[0]?.asks).toBe(false);

    const refused = await choose(h, call, "card-ship");

    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).not.toContain("asks the captain on a card");
    expect(refused.content[0]?.text).toContain("tick");
    expect(pressCard(h)).toBeUndefined();

    call.connector.tick("svc", { asks: true });
    await choose(h, call, "card-ship");
    expect(pressCard(h)).toBeDefined();
  });

  // The gate refuses a client only on a card of its own project, which needs a seeded project; the
  // refusal is raised here as that gate raises it, so the asking guards are what run.
  it.each([
    ["the refusal says the program is limited, though the store holds no limit", true, false],
    ["the store holds a project limit the refusal did not know", false, true],
  ])("raises no card when %s", async (_why, limited, project) => {
    const h = setup(fakeCrewmate());
    const call = await connect(h, []);
    if (project) call.connector.tick("svc", { project: "some-project" });
    call.connector.tools.call = async () => {
      throw new ConnectorGrantRefused("svc", ["merge"], "card-ship", "merge", "Merge", limited);
    };

    await call("choose", { card: "card-ship", version: "0/0", button: "merge" });

    expect(pressCard(h)).toBeUndefined();
  });

  it("gives Allow everything even when an edit of the file just gave the missing kind", async () => {
    const h = setup(fakeCrewmate());
    raiseMerge(h, "card-ship");
    const call = await connect(h, []);
    await choose(h, call, "card-ship");
    const file = join(call.dir, "connector", "connector.json");
    const kept = JSON.parse(readFileSync(file, "utf8"));
    kept.services[0].grants = ["merge"];
    writeFileSync(file, JSON.stringify(kept));

    await captainPresses(h, buttonOf(h, "allow-everything"));

    expect(call.connector.store.get("svc")?.everything).toBe(true);
    // The first line is the edit's own: every grant the file gives is told (docs/connector.md, "Writing a grant into the file").
    expect(call.lines).toEqual([
      "Gave svc: Merge",
      "Allowed svc to do everything, kinds added later included",
    ]);
  });

  it("tells the program the earlier words, not the card's, while the switch is off", async () => {
    const h = setup(fakeCrewmate());
    const call = await connect(h, []);
    const described = async () => {
      const out = JSON.parse(
        await call.connector.handle(
          "svc",
          JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
        ),
      ).result.tools as { name: string; description: string }[];
      return out.map((one) => one.description).join("\n");
    };
    expect(await described()).toContain("asks the captain on a card (once for each button)");

    call.connector.tick("svc", { asks: false });

    const off = await described();
    expect(off).toContain(
      "would refuse until the captain ticks them for it in Settings, Integrations",
    );
    expect(off).toContain("the pick waits in Settings, Integrations, where the captain clicks it");
    expect(off).not.toContain("asks the captain on a card (once for each button)");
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

    await h.supervisor.cardActions.act("card-connector-newbie", "allow-everything", "chrome");

    expect(fresh.connector.store.get("newbie")?.state).toBe("connected");
    expect(fresh.connector.store.get("newbie")?.grants).toEqual([...CONSENT_KINDS]);
    expect(fresh.lines).toEqual(["Allowed newbie to do everything, kinds added later included"]);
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
    await captainPresses(h, buttonOf(h, "allow-kind"));
    expect(call.connector.store.get("svc")?.grants).toEqual(kinds);
  });

  it("keeps the field in the file for a restart, reads an edit that turns it off, and keeps it through an edit that leaves it on", async () => {
    const h = setup(fakeCrewmate());
    const call = await connect(h, ["merge"]);
    call.connector.allow("everything:svc");
    const file = join(call.dir, "connector", "connector.json");
    const kept = JSON.parse(readFileSync(file, "utf8")).services[0];
    expect(kept).toMatchObject({ everything: true, grants: ["merge"] });

    writeFileSync(file, JSON.stringify({ version: 1, services: [{ ...kept, grants: [] }] }));
    expect(call.connector.store.get("svc")?.grants).toEqual([...CONSENT_KINDS]);

    kept.everything = false;
    writeFileSync(file, JSON.stringify({ version: 1, services: [kept] }));
    expect(call.connector.store.get("svc")?.grants).toEqual(["merge"]);
  });
});
