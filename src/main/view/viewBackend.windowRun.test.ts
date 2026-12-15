import type { HomeLinkOptions } from "@core/devices/homeLink";
import { JoinedHome } from "@core/devices/joinedHome";
import type { UpdateChecker } from "@core/update/updateChecker";
import { PROTOCOL_VERSION } from "@shared/ipc";
import { WINDOW_ASK_LIVE } from "@shared/windowAsks";
import type { WindowRunAsk } from "@shared/windowRun";
import { afterEach, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { ViewBackend } from "./viewBackend";

const views: ViewBackend[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.dispose();
});

const notUsed = (action: keyof UpdateChecker) => () => {
  throw new Error(`The update checker's ${action} is not used by this test.`);
};

const unusedUpdates: UpdateChecker = {
  getStatus: notUsed("getStatus"),
  checkNow: notUsed("checkNow"),
  setChannel: notUsed("setChannel"),
  openReleasePage: notUsed("openReleasePage"),
  install: notUsed("install"),
  later: notUsed("later"),
};

/**
 * A computer that views the first mate answers `window run --on <its name>` itself
 * (window-run-screens.md): the ask reaches its shell page through `windowRuns`,
 * five words long when it is a dry run, and a Mac with no page says so.
 *
 * This Mac's window joined to a first mate whose link only records what the
 * window sends it, and delivers what the home pushes through `hear`.
 */
function windowOnThisMac(
  extra: Partial<ConstructorParameters<typeof ViewBackend>[0]> = {},
  homeChanges: string[] | null = [],
  integrations: unknown = { integrations: [] },
) {
  const invoked: { channel: string; args: unknown }[] = [];
  let hear: HomeLinkOptions["onLive"];
  let push: HomeLinkOptions["onPush"] | undefined;
  let welcomed: HomeLinkOptions["onCaughtUp"] | undefined;
  const view = new ViewBackend({
    joined: new JoinedHome(scratchDir("view-reach-")),
    record: {
      version: 1,
      grant: {
        at: "127.0.0.1:1",
        homeKey: "unused",
        deviceId: "view",
        kind: "view",
        key: "unused",
        cert: "unused",
      },
      name: null,
      joinedAt: 1,
    },
    broadcast: () => {},
    notifications: { supported: () => false, focused: () => true, show: () => {} },
    onThisMac: () => {},
    onRemoved: () => {},
    updates: unusedUpdates,
    link: (options) => {
      hear = options.onLive;
      push = options.onPush;
      welcomed = options.onCaughtUp;
      return {
        start: () => {},
        state: () => ({
          contact: "in-reach",
          access: "full",
          homeVersion: PROTOCOL_VERSION,
          homeChanges,
          name: null,
          takesWork: null,
          onHomeMac: null,
          heardAt: null,
          removed: false,
        }),
        invoke: (async (channel: string, args: unknown) => {
          invoked.push({ channel, args });
          if (channel === "inf:integrations:list") return integrations;
          return channel === "inf:command:op" ? { ok: true, data: { value: 1 } } : { ok: true };
        }) as never,
        leave: async () => true,
        close: () => {},
      };
    },
    ...extra,
  });
  views.push(view);
  const ask = (args: unknown[], channel = "inf:window:run") =>
    hear?.(WINDOW_ASK_LIVE, { id: "ask-1", deviceId: "view", channel, args });
  return {
    invoked,
    ask,
    view,
    push: (channel: string, payload: unknown) => push?.(channel, payload, false),
    welcome: () => welcomed?.("reload"),
  };
}

it("hands a window run, its target and its dry word to this Mac's shell page and answers what it said", async () => {
  const asked: WindowRunAsk[] = [];
  const { invoked, ask } = windowOnThisMac({
    windowRuns: async (one) => {
      asked.push(one);
      return { ran: true, message: "Done is the button." };
    },
  });
  ask(["cards.done", false, "mini", "card-1", true]);
  await expect.poll(() => invoked.length, { timeout: 4_000 }).toBe(1);
  expect(asked).toEqual([{ kind: "run", command: "cards.done", target: "card-1", dry: true }]);
  expect(invoked[0]).toEqual({
    channel: "inf:view:answer",
    args: ["ask-1", { ok: true, result: { ran: true, message: "Done is the button." } }],
  });
});

it("lists this Mac's commands through its shell page", async () => {
  const asked: WindowRunAsk[] = [];
  const { invoked, ask } = windowOnThisMac({
    windowRuns: async (one) => {
      asked.push(one);
      return { commands: [] } as never;
    },
  });
  ask([], "inf:window:commands");
  await expect.poll(() => invoked.length, { timeout: 4_000 }).toBe(1);
  expect(asked).toEqual([{ kind: "list" }]);
});

it("answers a window run with an error when this Mac has no shell page to hand it to", async () => {
  const { invoked, ask } = windowOnThisMac();
  ask(["cards.next"]);
  await expect.poll(() => invoked.length, { timeout: 4_000 }).toBe(1);
  expect(invoked[0]).toMatchObject({
    channel: "inf:view:answer",
    args: ["ask-1", { ok: false }],
  });
});

// FORK-435 door-everywhere (3): a command run on this Mac goes to a first mate that lists the relay, over this window's own connection.
it("sends a command's operation to the first mate over this window's connection", async () => {
  const { invoked, view } = windowOnThisMac({}, ["command-relay"]);
  const answer = await view.relayCommand("captain.request", {
    channel: "inf:cards:list",
    args: [],
  });
  expect(answer).toEqual({ ok: true, data: { value: 1 } });
  expect(invoked).toEqual([
    {
      channel: "inf:command:op",
      args: ["captain.request", { channel: "inf:cards:list", args: [] }],
    },
  ]);
});

it("says the first mate is older, and asks it nothing, when it does not list the relay", async () => {
  const { invoked, view } = windowOnThisMac();
  await expect(
    view.relayCommand("captain.request", { channel: "inf:cards:list", args: [] }),
  ).rejects.toThrow("older than this Infinitary");
  expect(invoked).toEqual([]);
});

it("does not call a first mate it has not reached yet older than this Infinitary", async () => {
  const { view } = windowOnThisMac({}, null);
  await expect(
    view.relayCommand("captain.request", { channel: "inf:cards:list", args: [] }),
  ).resolves.toEqual({ ok: true, data: { value: 1 } });
});

// The command's switch in Settings, Integrations, is read here so no window command makes a trip to learn it.
const inboxRow = (paused: boolean) => ({
  integrations: [
    {
      id: "inbox",
      kind: "inbox",
      name: "Infinitary Inbox",
      account: null,
      health: "ok",
      paused,
      actions: [],
    },
  ],
});

it("knows the command's switch is not heard, then off, then on, from the first mate's pushes", async () => {
  const { view, push } = windowOnThisMac({}, ["command-relay"]);
  expect(view.commandOn()).toBeNull();
  push("inf:integrations", inboxRow(false));
  expect(view.commandOn()).toBe(true);
  push("inf:integrations", inboxRow(true));
  expect(view.commandOn()).toBe(false);
  push("inf:integrations", inboxRow(false));
  push("inf:integrations", { integrations: [] });
  expect(view.commandOn()).toBe(false);
});

it("reads the command's switch from the first mate's list at each welcome", async () => {
  const { view, welcome } = windowOnThisMac({}, ["command-relay"], inboxRow(false));
  expect(view.commandOn()).toBeNull();
  welcome();
  await expect.poll(() => view.commandOn(), { timeout: 4_000 }).toBe(true);
});
