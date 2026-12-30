import { WINDOW_ASK_LIVE, type WindowAsk } from "@shared/windowAsks";
import { WINDOW_RUN_PHONE_CHANGE, WINDOW_RUN_SCREENS_CHANGE } from "@shared/windowRun";
import { expect, it } from "vitest";
import { connectClient } from "../../../tests/helpers/connectionClient";
import { home } from "../../../tests/helpers/connectionHome";
import type { CoreDispatch } from "../dispatcher";
import { homeViewWindows, type ViewWindows } from "../viewWindows";
import { windowRunChannels } from "../windowRunChannels";

/**
 * The captain's goal for the phone apps (phone-commands of FORK-435): a phone
 * is asked to run a window command only when its hello lists
 * `window-run-phone`, over the real connection; a phone that lists only
 * `window-run-screens` is never asked and is told Infinitary is not open there.
 */
const askOf = (client: Awaited<ReturnType<typeof connectClient>>) =>
  new Promise<WindowAsk>((resolve) => {
    const look = () => {
      const live = client.lives.find((entry) => entry.channel === WINDOW_ASK_LIVE);
      if (live) resolve(live.payload as WindowAsk);
      else setImmediate(look);
    };
    look();
  });

async function world() {
  let windows: ViewWindows | undefined;
  const at = await home({
    dispatch: (async (channel, args, actor) => {
      if (channel === "inf:view:answer") {
        const [id, answer] = args as [string, unknown];
        return windows?.answered(id, answer, actor);
      }
      throw new Error(`Unexpected ${channel}`);
    }) as CoreDispatch,
  });
  windows = homeViewWindows({
    liveToView: (deviceId, channel, payload, change, one) =>
      at.connection.liveToView(deviceId, channel, payload, change, one),
  });
  const grant = await at.join("view", "Pocket");
  const core = windowRunChannels(windows, {
    devices: () => [{ id: grant.deviceId, name: "Pocket", system: "ios" }],
    ownName: () => "Studio",
  });
  return { grant, core };
}

it("asks a phone that lists window-run-phone and hears its answer", async () => {
  const { grant, core } = await world();
  const phone = await connectClient(grant, {
    changes: [WINDOW_RUN_SCREENS_CHANGE, WINDOW_RUN_PHONE_CHANGE],
  });
  const run = core["inf:window:run"]("cards.next", false, "iphone");
  const ask = await askOf(phone);
  expect(ask).toMatchObject({ channel: "inf:window:run", args: ["cards.next"] });
  await phone.invoke("inf:view:answer", [
    ask.id,
    { ok: true, result: { ran: true, message: "ran" } },
  ]);
  await expect(run).resolves.toEqual({ ran: true, message: "ran" });
  await phone.close();
});

it("never asks a phone that lists window-run-screens but not window-run-phone", async () => {
  const { grant, core } = await world();
  const older = await connectClient(grant, { changes: [WINDOW_RUN_SCREENS_CHANGE] });
  const answer = await core["inf:window:run"]("cards.next", false, "iphone");
  expect(answer).toMatchObject({ ran: false, why: "closed" });
  expect(older.lives.filter((entry) => entry.channel === WINDOW_ASK_LIVE)).toEqual([]);
  await older.close();
});
