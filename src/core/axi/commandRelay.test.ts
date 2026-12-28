import { describe, expect, it } from "vitest";
import type { CoreDispatch } from "../dispatcher";
import { CommandDoor, RELAYED_CHANNELS, relayReaches } from "./commandDoor";
import { CommandRelay } from "./commandRelay";

/**
 * FORK-435 door-everywhere (3): a command run on a computer whose window
 * controls this first mate reaches it as the captain at that computer, so its
 * reach and refusals match the window's (docs/connection.md, "The window's
 * own door").
 */

function door(on = true) {
  const dispatched: { channel: string; args: unknown; actor: unknown }[] = [];
  const notes: unknown[] = [];
  const dispatch = (async (channel: string, args: unknown, actor: unknown) => {
    dispatched.push({ channel, args, actor });
    return { ok: true };
  }) as unknown as CoreDispatch;
  const opened = new CommandDoor({
    channel: { person: async () => {} },
    dispatch,
    events: { subscribe: () => () => {} },
    inbox: {
      on,
      kept: true,
      door: {
        note: (input) => {
          notes.push(input);
          return { id: "evt-1", recorded: true } as never;
        },
        receipts: () => ({ receipts: [], cursor: 0, more: false }),
        oldNameRan: () => {},
      },
    },
  });
  return { opened, dispatched, notes };
}

describe("a command run from a computer whose window controls this first mate", () => {
  it("runs a request a window may ask as the captain, and answers its value", async () => {
    const { opened, dispatched } = door();
    const answer = await opened.relay("captain.request", { channel: "inf:cards:list", args: [] });
    expect(answer).toEqual({ ok: true, data: { value: { ok: true } } });
    expect(dispatched).toEqual([
      { channel: "inf:cards:list", args: [], actor: { kind: "captain" } },
    ]);
  });

  it("refuses a request only the first mate's own computer asks, as the window would be", async () => {
    const { opened, dispatched } = door();
    const answer = await opened.relay("captain.request", {
      channel: "inf:settings:keys:get",
      args: [],
    });
    expect(answer).toMatchObject({ ok: false, invalid: false });
    expect(answer.ok === false && answer.text).toContain(
      "only on the computer this first mate runs on",
    );
    expect(dispatched).toEqual([]);
  });

  it("lets a program move another screen, which only the first mate can send on", () => {
    expect(relayReaches("inf:window:run")).toBe(true);
    expect(relayReaches("inf:window:commands")).toBe(true);
    expect(RELAYED_CHANNELS).toContain("inf:cards:list");
    expect(RELAYED_CHANNELS).not.toContain("inf:settings:keys:get");
  });

  it("reports an ask the contract refuses as invalid, which the command exits 2 on", async () => {
    const { opened } = door();
    const answer = await opened.relay("captain.request", {
      channel: "inf:cards:list",
      args: ["unexpected"],
    });
    expect(answer).toMatchObject({ ok: false, invalid: true });
  });

  it("refuses everything while the inbox's switch is off, as the local door does", async () => {
    const { opened, dispatched, notes } = door(false);
    const request = await opened.relay("captain.request", { channel: "inf:cards:list", args: [] });
    const note = await opened.relay("inbox.note", { text: "hello" });
    expect(request).toMatchObject({ ok: false });
    expect(note).toMatchObject({ ok: false });
    expect(dispatched).toEqual([]);
    expect(notes).toEqual([]);
  });

  it("records a note in the first mate's inbox", async () => {
    const { opened, notes } = door();
    const answer = await opened.relay("inbox.note", { text: "from the macbook", source: "talon" });
    expect(answer).toMatchObject({ ok: true });
    expect(notes).toEqual([{ text: "from the macbook", source: "talon" }]);
  });

  it("answers that the first mate is starting until its door is bound", async () => {
    const answer = await new CommandRelay().run("captain.request", {
      channel: "inf:cards:list",
      args: [],
    });
    expect(answer).toMatchObject({ ok: false });
  });
});
