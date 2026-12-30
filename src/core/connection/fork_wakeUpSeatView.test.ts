import { expect, it } from "vitest";
import { connectClient } from "../../../tests/helpers/connectionClient";
import { home } from "../../../tests/helpers/connectionHome";
import type { CoreDispatch } from "../dispatcher";
import { WAKE_UP_SEAT_CHANGE } from "./cardCompatibility";

// connector-wake-up-seat.md: an older view decodes a connected service with a strict schema, so
// the home leaves `wakeUps` off what it sends a view that does not list the change - the list,
// and the answer to pausing or removing a service, which carries the same list.
it("leaves a service's wake-up seat off a view that cannot read it", async () => {
  const service = {
    name: "kiosk",
    state: "connected",
    paused: false,
    abilities: ["read", "talk"],
    grants: [],
    picks: [],
  };
  const view = { integrations: [], addable: [], connectors: [{ ...service, wakeUps: true }] };
  const at = await home({
    dispatch: (async (channel) => {
      if (
        channel === "inf:integrations:list" ||
        channel === "inf:connector:pause" ||
        channel === "inf:connector:remove"
      )
        return view;
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const older = await connectClient(await at.join(), { changes: ["connector-services"] });
  const current = await connectClient(await at.join(), {
    changes: ["connector-services", WAKE_UP_SEAT_CHANGE],
  });
  const olderReads = { ...view, connectors: [service] };
  expect(await older.invoke("inf:integrations:list", [])).toEqual(olderReads);
  expect(await older.invoke("inf:connector:pause", ["kiosk", true])).toEqual(olderReads);
  expect(await older.invoke("inf:connector:remove", ["kiosk"])).toEqual(olderReads);
  expect(await current.invoke("inf:integrations:list", [])).toEqual(view);
  expect(await current.invoke("inf:connector:pause", ["kiosk", true])).toEqual(view);
  for (const one of [older, current]) await one.close();
});
