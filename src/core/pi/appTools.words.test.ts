import type { ActionName, HandoverOffer } from "@shared/actions";
import { ANTIGRAVITY_PROVIDER_ID } from "@shared/antigravity";
import type { CoreInvokeChannel } from "@shared/ipc";
import type { LogLinksView } from "@shared/logLinks";
import { UNMANAGED } from "@shared/managedPolicy";
import { runComingSoonProviders, setComingSoonProviders } from "@shared/providers";
import type { WordsPassed } from "@shared/wordsAuthority";
import { describe, expect, it } from "vitest";
import type { CoreDispatch } from "../dispatcher";
import { createAppTools } from "./appTools";

const window = { kind: "window" } as const;
const words = (over: Partial<WordsPassed> = {}): WordsPassed => ({
  words: "turn the Mac mini's Can take work off",
  from: "turn",
  screen: window,
  seq: 1,
  ...over,
});

/** A home with one computer whose Can take work switch is on, and every call the first mate's tools make of it. */
function setup(seq = { now: 1 }, passed: () => WordsPassed | { text: string } = () => words()) {
  const calls: { channel: string; args: unknown; actorWords?: WordsPassed }[] = [];
  let workOn = true;
  const device = () => ({
    id: "mini",
    inReach: true,
    kind: "computer",
    name: "Mac mini",
    abilities: { control: { on: true }, work: { on: workOn } },
  });
  const dispatch = (async (channel: CoreInvokeChannel, args: unknown, actor?: unknown) => {
    calls.push({
      channel,
      args,
      actorWords: (actor as { words?: WordsPassed } | undefined)?.words,
    });
    // A computer's own acts read the home's policy first (`handoverOffer`): no policy here.
    if (channel === "inf:policy:get") return UNMANAGED;
    if (channel === "inf:integrations:list")
      return { integrations: [{ id: "github", secrets: [{ name: "token" }] }, { id: "slack" }] };
    if (channel === "inf:log-links:list")
      return { links: [], page: logPage.at } satisfies LogLinksView;
    if (channel === "inf:accounts:list") return [{ id: "acct-1", provider: "openai-codex" }];
    if (channel === "inf:accounts:use-when:read") return { recommendationTool: { kind: "none" } };
    if (channel === "inf:standby:list")
      return { standbys: [], twoHomes: { deviceId: "mini", name: "Mac mini" } };
    if (channel === "inf:automation:kept")
      return {
        jobs: [
          {
            id: "job-1",
            label: "dev server",
            computerName: "Mac mini",
            removeFailed: { outcome: "timed out" },
          },
        ],
      };
    if (channel === "inf:devices:list")
      return [device(), { ...device(), id: "air", name: "Air", otherVersion: "0.8.1" }];
    if (channel === "inf:devices:set-ability") {
      workOn = (args as [string, string, boolean])[2];
      return [device()];
    }
    return undefined;
  }) as unknown as CoreDispatch;
  const logPage = { at: "desk:47624" as string | null };
  const arrived: { action: string; target: string; arrival?: unknown }[] = [];
  const cards: string[] = [];
  const offers: HandoverOffer[] = [];
  const window = { opened: true, unknown: false };
  const lastAct = {
    current: undefined as
      | { action: ActionName; reverse: Record<string, unknown> | null }
      | undefined,
  };
  const tools = createAppTools({
    dispatch,
    handover: (target, offer) => {
      cards.push(String(target));
      offers.push(offer);
      return "card";
    },
    arrive: async (target, offer, facts) => {
      arrived.push({ action: facts.action, target: String(target), arrival: offer.arrival });
      offers.push(offer);
      if (window.unknown)
        return { opened: false, message: "The window did not answer.", unknown: true };
      return window.opened
        ? { opened: true, device: "MacBook" }
        : { opened: false, message: "No window is open on MacBook." };
    },
    lastWordsAct: () => lastAct.current,
    actor: () => ({ kind: "firstmate", wake: "captain" }),
    words: (_cite, _action) => {
      const checked = passed();
      return "text" in checked ? { ok: false, text: checked.text } : { ok: true, passed: checked };
    },
    wordsSeq: () => seq.now,
    connectorHolds: (service, kind) => service === "zapier" && kind === "app",
  });
  const change = tools.find((tool) => tool.name === "app_change");
  if (!change) throw new Error("Missing app_change");
  const run = async (params: Record<string, unknown>) =>
    (await change.run(params as never)).text as string;
  return { calls, arrived, cards, offers, lastAct, logPage, window, run, workOn: () => workOn };
}
const turnOff = {
  action: "device-ability" as ActionName,
  value: { deviceId: "mini", ability: "work", on: false },
  evidence: "turn the Mac mini's Can take work off",
};

// Intent: FORK-737 part 1 and the journey - a typed ask turns a computer's Can take work off.
describe("app_change on the captain's words", () => {
  it("without a citation offers the card and changes nothing", async () => {
    const { run, workOn, calls } = setup();
    await run({ ...turnOff });
    expect(workOn()).toBe(true);
    expect(calls.some((call) => call.channel === "inf:devices:set-ability")).toBe(false);
  });

  it("runs the act on a passing citation and tells the dispatcher whose words ran it", async () => {
    const { run, workOn, calls } = setup();
    const answer = JSON.parse(await run({ ...turnOff, from: "turn" }));
    expect(workOn()).toBe(false);
    expect(answer.onYourWords).toBe(true);
    const change = calls.find((call) => call.channel === "inf:devices:set-ability");
    expect(change?.actorWords?.words).toBe("turn the Mac mini's Can take work off");
  });

  it("refuses with the host's words when the citation fails", async () => {
    const { run, workOn } = setup(undefined, () => ({ text: "Words refused: nothing ran. none" }));
    expect(await run({ ...turnOff, from: "no-card" })).toContain("Words refused");
    expect(workOn()).toBe(true);
  });

  // Intent: FORK-737 question 2 - a program's words run only what it ticked.
  it("refuses words that came through a program that holds no tick for the act", async () => {
    const { run, workOn } = setup(undefined, () =>
      words({ screen: { kind: "connector", service: "other" } }),
    );
    expect(await run({ ...turnOff, from: "turn" })).toContain("run only what you ticked");
    expect(workOn()).toBe(true);
  });

  it("runs an act for a program that holds the tick", async () => {
    const { run, workOn } = setup(undefined, () =>
      words({ screen: { kind: "connector", service: "zapier" } }),
    );
    await run({ ...turnOff, from: "turn" });
    expect(workOn()).toBe(false);
  });

  it("opens the place for a sign-in or a key and runs nothing, so no value passes through", async () => {
    const { run, calls, arrived, cards } = setup();
    const answer = await run({
      action: "device-invite",
      value: { name: "Laptop" },
      evidence: "add my laptop",
      from: "turn",
    });
    expect(calls.some((call) => call.channel === "inf:devices:invite")).toBe(false);
    expect(arrived.map((each) => each.action)).toEqual(["device-invite"]);
    expect(cards).toEqual([]);
    expect(answer).not.toMatch(/https?:\/\//);
  });

  it("opens the place for an act with no request of its own, such as updating a computer", async () => {
    const { run, calls, arrived, cards } = setup();
    const answer = await run({
      action: "device-update",
      value: { deviceId: "air" },
      evidence: "update the Air",
      from: "turn",
    });
    expect(arrived.map((each) => each.action)).toEqual(["device-update"]);
    expect(calls.some((call) => call.channel === "inf:devices:update")).toBe(false);
    expect(cards).toEqual([]);
    expect(answer).toContain("in the window on MacBook");
  });

  it("files the card and says no window took the step when none was there", async () => {
    const { run, window, cards } = setup();
    window.opened = false;
    const answer = await run({
      action: "device-invite",
      value: { name: "Laptop" },
      evidence: "add my laptop",
      from: "turn",
    });
    expect(cards).toEqual(["devices"]);
    expect(answer).toContain("No window took it: No window is open on MacBook.");
    expect(answer).not.toContain("Opened");
  });

  it("starts the named provider's sign-in on arrival and refuses a provider the app does not offer", async () => {
    const { run, arrived } = setup();
    await run({
      action: "account-sign-in",
      value: { provider: "openai-codex" },
      evidence: "sign in to Codex",
      from: "turn",
    });
    expect(arrived.at(-1)).toMatchObject({
      action: "account-sign-in",
      arrival: { addAccount: "openai-codex" },
    });
    const refused = await run({
      action: "account-sign-in",
      value: { provider: "no-such-provider" },
      evidence: "sign in",
      from: "turn",
    });
    expect(refused).toContain("not a provider the app offers");
    expect(arrived).toHaveLength(1);
  });

  it("says it cannot tell and files no card when the window never answered", async () => {
    const { run, window, cards } = setup();
    window.unknown = true;
    const answer = await run({
      action: "device-invite",
      value: { name: "Laptop" },
      evidence: "add my laptop",
      from: "turn",
    });
    expect(cards).toEqual([]);
    expect(answer).toContain("I cannot tell whether it opened");
    expect(answer).not.toContain("Opened");
  });

  it("signs an existing account in again, and refuses an account or a coming-soon provider it cannot start", async () => {
    const { run, arrived } = setup();
    await run({
      action: "account-sign-in",
      value: { accountId: "acct-1" },
      evidence: "sign in to my Codex account again",
      from: "turn",
    });
    expect(arrived.at(-1)).toMatchObject({ arrival: { restoreAccountId: "acct-1" } });
    const unknownAccount = await run({
      action: "account-sign-in",
      value: { accountId: "acct-9" },
      evidence: "sign in again",
      from: "turn",
    });
    expect(unknownAccount).toContain("is not one of the captain's accounts");
    // The build turns no provider off, so the off state names the one it turns off.
    setComingSoonProviders([ANTIGRAVITY_PROVIDER_ID]);
    runComingSoonProviders(false);
    const comingSoon = await run({
      action: "account-sign-in",
      value: { provider: ANTIGRAVITY_PROVIDER_ID },
      evidence: "sign in to Antigravity",
      from: "turn",
    }).finally(() => {
      runComingSoonProviders(true);
      setComingSoonProviders([]);
    });
    expect(comingSoon).toContain("not a provider the app offers");
    expect(arrived).toHaveLength(1);
  });

  it("says no sign-in started when neither a provider nor an account was named", async () => {
    const { run, arrived } = setup();
    const answer = await run({
      action: "account-sign-in",
      value: {},
      evidence: "sign in",
      from: "turn",
    });
    expect(arrived.at(-1)).toMatchObject({ arrival: {} });
    expect(answer).toContain(
      "No sign-in started: no provider or account was named. Ask the captain which",
    );
    expect(answer).not.toContain("Open Settings → Intelligence; no provider");
  });

  it("files a plain card that only opens Settings when neither was named and no window took it", async () => {
    const { run, window, offers, cards } = setup();
    window.opened = false;
    const answer = await run({
      action: "account-sign-in",
      value: {},
      evidence: "sign in",
      from: "turn",
    });
    expect(cards).toEqual(["subscriptions"]);
    const card = offers.at(-1);
    expect(card?.title).toBe("Add or sign in to an account");
    expect(card?.label).toBe("Open Settings");
    expect(card?.paragraphs.join(" ")).not.toContain("Ask the captain");
    expect(answer).toContain("Ask the captain which provider to add");
  });

  it("opens the named key's box on arrival, refuses one it does not know and says which is missing when none is named", async () => {
    const { run, arrived } = setup();
    await run({
      action: "integration-key",
      value: { id: "github" },
      evidence: "enter the GitHub key",
      from: "turn",
    });
    expect(arrived.at(-1)).toMatchObject({
      arrival: { section: "integrations", item: "key:github" },
    });
    await run({
      action: "decision-key",
      value: { model: "jev" },
      evidence: "enter the Jev key",
      from: "turn",
    });
    expect(arrived.at(-1)).toMatchObject({ arrival: { item: "decision-key:jev" } });
    await run({
      action: "custom-connection",
      value: {},
      evidence: "add a custom connection",
      from: "turn",
    });
    expect(arrived.at(-1)).toMatchObject({ arrival: { item: "custom-connection" } });
    const unkeyed = await run({
      action: "integration-key",
      value: { id: "slack" },
      evidence: "key",
      from: "turn",
    });
    expect(unkeyed).toContain("is not an integration with a key to enter");
    const none = await run({
      action: "decision-key",
      value: {},
      evidence: "enter a key",
      from: "turn",
    });
    expect(none).toContain("No key box opened: no decision model was named");
    expect(arrived).toHaveLength(3 + 1);
  });

  it("refuses a card's own button as words and says why", async () => {
    const { run } = setup();
    const answer = await run({
      action: "card-close",
      value: {},
      evidence: "close it",
      from: "turn",
    });
    expect(answer).toContain("press it with card-press");
  });

  it("takes an act back by putting the replaced value back, not by flipping the current one", async () => {
    const { run, workOn, lastAct } = setup();
    await run({ ...turnOff, from: "turn" });
    expect(workOn()).toBe(false);
    lastAct.current = {
      action: "device-ability",
      reverse: { deviceId: "mini", ability: "work", on: true },
    };
    await run({
      action: "device-ability",
      value: {},
      evidence: "undo that",
      from: "turn",
      undo: true,
    });
    expect(workOn()).toBe(true);
  });

  it("refuses an undo that names an action other than the latest one", async () => {
    const { run, workOn, lastAct } = setup();
    await run({ ...turnOff, from: "turn" });
    lastAct.current = {
      action: "diagnostics",
      reverse: { args: ["diagnostics", false] },
    };
    const answer = await run({
      action: "device-ability",
      value: {},
      evidence: "undo that",
      from: "turn",
      undo: true,
    });
    expect(workOn()).toBe(false);
    expect(answer).toContain("diagnostics");
  });

  it("says plainly when there is nothing to take back", async () => {
    const { run } = setup();
    expect(
      await run({
        action: "device-ability",
        value: {},
        evidence: "undo that",
        from: "turn",
        undo: true,
      }),
    ).toContain("No earlier act");
  });
});

// Intent: FORK-737 question 1 - an act marked destructive reads back, and runs on a newer typed yes.
describe("readback", () => {
  const remove = {
    action: "device-remove" as ActionName,
    value: { deviceId: "mini" },
    evidence: "remove the Mac mini",
    from: "turn",
  };

  it("answers with host-written words and an id, and runs nothing", async () => {
    const { run, calls } = setup();
    const answer = JSON.parse(await run(remove));
    expect(answer.readback).toMatch(/^rb-/);
    expect(answer.say).toContain("Remove Mac mini?");
    expect(answer.say).toContain("Say yes to this and I will do it.");
    expect(calls.some((call) => call.channel === "inf:devices:remove")).toBe(false);
  });

  it("reads back a move of the first mate by the computer's name, as an act it does", async () => {
    const { run } = setup();
    const answer = JSON.parse(
      await run({
        action: "home-move",
        value: { deviceId: "mini" },
        evidence: "move home",
        from: "turn",
      }),
    );
    expect(answer.say).toContain("moves your first mate and its whole record to Mac mini");
    expect(answer.say).toContain("Say yes to this and I will do it.");
    expect(answer.say).not.toContain("open the place");
  });

  it("does not run a removal read back for one computer on a yes given for another", async () => {
    const seq = { now: 5 };
    let typed = 5;
    const { run, calls } = setup(seq, () => words({ seq: typed }));
    const { readback } = JSON.parse(await run(remove));
    typed = 6;
    const other = JSON.parse(await run({ ...remove, value: { deviceId: "air" }, readback }));
    expect(other.readback).toBeDefined();
    expect(calls.some((call) => call.channel === "inf:devices:remove")).toBe(false);
  });

  it("does not run on words typed before the readback", async () => {
    const seq = { now: 5 };
    const { run, calls } = setup(seq, () => words({ seq: 5 }));
    const { readback } = JSON.parse(await run(remove));
    // The same message again is not a yes typed after the readback.
    const again = JSON.parse(await run({ ...remove, readback }));
    expect(again.readback).toBeDefined();
    expect(calls.some((call) => call.channel === "inf:devices:remove")).toBe(false);
  });

  it("runs on a typed message newer than the readback, once", async () => {
    const seq = { now: 5 };
    let typed = 5;
    const { run, calls } = setup(seq, () => words({ seq: typed }));
    const { readback } = JSON.parse(await run(remove));
    typed = 6;
    await run({ ...remove, readback });
    expect(calls.filter((call) => call.channel === "inf:devices:remove")).toHaveLength(1);
    // The id is used up: the next call reads back again.
    expect(JSON.parse(await run({ ...remove, readback })).readback).toBeDefined();
  });

  // Intent: the approved plan reads back every act that cannot be undone, and runs it only on a yes typed after the readback.
  it.each([
    ["home-move", { deviceId: "mini" }, "inf:home-move:start"],
    ["device-carry-on", { args: ["mini", "air"] }, "inf:devices:carry-on"],
    ["keep-home", { keep: "other" }, "inf:standby:keep-home"],
    ["kept-job-forget", { id: "job-1" }, "inf:automation:kept-forget"],
    [
      "recommendation-tool-set",
      { args: [{ kind: "command", path: "/opt/pick" }] },
      "inf:accounts:recommendation-tool",
    ],
  ] as const)(
    "reads %s back, sends nothing, and runs once on a newer yes",
    async (action, value, channel) => {
      let typed = 5;
      const { run, calls } = setup({ now: 5 }, () => words({ seq: typed }));
      const ask = { action: action as ActionName, value, evidence: "do it", from: "turn" };
      const { readback } = JSON.parse(await run(ask));
      expect(readback).toMatch(/^rb-/);
      expect(calls.some((call) => call.channel === channel)).toBe(false);
      typed = 6;
      const answer = await run({ ...ask, readback });
      expect(
        calls.filter((call) => call.channel === channel),
        answer,
      ).toHaveLength(1);
    },
  );
});

// Intent: the captain's ask that the log open on their devices without their making links: their
// words open it, and where words cannot (a phone, a closed window, nothing cited) a card does.
describe("app_change open-log", () => {
  const openLog = {
    action: "open-log" as ActionName,
    value: { on: "MacBook" },
    evidence: "find a way to do this for me",
  };

  it("opens on the cited words, with no card, and answers no address", async () => {
    const { run, arrived, cards, offers } = setup();
    const answer = await run({ ...openLog, from: "turn" });
    expect(arrived.map((one) => one.action)).toEqual(["open-log"]);
    expect(offers[0]?.opensLog).toEqual({ on: "MacBook" });
    expect(answer).toContain("in the browser on MacBook");
    expect(answer).not.toContain("http");
    expect(cards).toEqual([]);
  });

  it("puts up the card, and says why, when the words alone could not open it", async () => {
    const { run, cards, window } = setup();
    window.opened = false;
    const answer = await run({ ...openLog, from: "turn" });
    expect(cards).toEqual(["settings"]);
    expect(answer).toContain("No window is open on MacBook.");
  });

  it("puts up the card and asks no window with no words cited", async () => {
    const { run, arrived, cards } = setup();
    await run(openLog);
    expect(arrived).toEqual([]);
    expect(cards).toEqual(["settings"]);
  });

  it("opens nothing and offers no card while the web view is off, and says where to turn it on", async () => {
    const { run, arrived, cards, logPage } = setup();
    logPage.at = null;
    expect(await run({ ...openLog, from: "turn" })).toContain("Settings → General → Web view");
    expect([...arrived, ...cards]).toEqual([]);
  });
});
