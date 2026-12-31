import { LOCAL_CLIENT } from "@core/connection/connection";
import { ViewWindows } from "@core/viewWindows";
import { hostActOn, openHere } from "@core/windowRunChannels";
import type { HostAct } from "@shared/fork_hostActs";
import { answerWindowAsk } from "@shared/windowAnswer";
import { WINDOW_ASK_LIVE } from "@shared/windowAsks";
import { describe, expect, it } from "vitest";
import { askOf, isPageAsk } from "./windowRuns";

/**
 * An act of a window's own program, asked for an admin program
 * (docs/helper/fork_admin-controls.md, "The window's own program"): the
 * core's ask, the contract's check of its words, the window's reading of
 * them and the answer's way back, with only the window's page stood in.
 */

const KEYMAP = { version: 2, preset: "vim", keys: {}, kept: {} };

/** The home's windows, with this computer's window answering each ask through `page`. */
function given(page: (ask: ReturnType<typeof askOf>) => unknown, lists = true) {
  const sent: { change: string; args: unknown[] }[] = [];
  const windows: ViewWindows = new ViewWindows({
    liveToView: (deviceId, channel, payload, change) => {
      if (channel !== WINDOW_ASK_LIVE || !lists) return false;
      sent.push({ change, args: (payload as { args: unknown[] }).args });
      void answerWindowAsk(
        payload,
        deviceId,
        async (asked, args) => {
          if (!isPageAsk(asked)) throw new Error("not a page's ask");
          return page(askOf(asked, args));
        },
        async (id, answer) => windows.answered(id, answer, { kind: "captain" }),
      );
      return true;
    },
  });
  return { windows, sent };
}

describe("an act of a window's own program", () => {
  it("reaches the window's page as the ask's second word, and its answer comes back", async () => {
    const host: HostAct = { act: "keys.save", args: [KEYMAP] };
    const { windows, sent } = given((ask) => ({
      ran: true,
      message: "ran",
      value: ask.kind === "open" ? { asked: ask.host ?? null, effect: ask.effect ?? null } : null,
    }));
    expect(await hostActOn(windows)(host)).toEqual({
      ran: true,
      message: "ran",
      value: { asked: host, effect: null },
    });
    expect(sent).toEqual([{ change: "admin-host-acts", args: [null, host] }]);
  });

  it("asks only a window that lists the change, and says so in words when none does", async () => {
    const { windows, sent } = given(() => ({ ran: true, message: "ran" }), false);
    const answer = await hostActOn(windows)({ act: "keys.read", args: [] });
    expect(answer.ran).toBe(false);
    expect(answer.message).not.toBe("");
    expect(sent).toEqual([]);
  });

  it("refuses an act the window's program does not have, before any window hears it", async () => {
    const { windows, sent } = given(() => ({ ran: true, message: "ran" }));
    const answer = await hostActOn(windows)({ act: "app.format-disk", args: [] } as never);
    expect(answer.ran).toBe(false);
    expect(sent).toEqual([]);
  });

  it("leaves a press's own open as it was: one word, and no act", async () => {
    const { windows, sent } = given((ask) => ({
      ran: true,
      message: "ran",
      value: ask.kind === "open" && ask.host === undefined,
    }));
    expect(await openHere(windows)(null)).toMatchObject({ ran: true, value: true });
    expect(sent).toEqual([{ change: "connector-every-button", args: [null] }]);
    expect(sent[0]?.args).toHaveLength(1);
  });

  it("names this computer's window when no computer is named", async () => {
    const asked: string[] = [];
    const windows = new ViewWindows({
      liveToView: (deviceId) => {
        asked.push(deviceId);
        return false;
      },
    });
    await hostActOn(windows)({ act: "keys.read", args: [] });
    await hostActOn(windows)(
      { act: "keys.read", args: [] },
      { deviceId: "device-macbook", name: "MacBook" },
    );
    expect(asked).toEqual([LOCAL_CLIENT, "device-macbook"]);
  });
});
