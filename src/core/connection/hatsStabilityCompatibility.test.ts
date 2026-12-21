import { DEFAULT_HATS, hatsSettingsSchema } from "@shared/hats";
import { expect, it } from "vitest";
import { connectClient } from "../../../tests/helpers/connectionClient";
import { home } from "../../../tests/helpers/connectionHome";
import type { CoreDispatch } from "../dispatcher";

// FORK-909 (hats-stability.md): a view from before Hat stability reads the hats row strictly,
// so it is never answered or pushed the new field and keeps the rest of the row; a view
// naming the change reads it.
it("leaves stability out of the hats row for a view without the change", async () => {
  const row = { ...DEFAULT_HATS, stability: "balanced" as const };
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:settings:hats:get" || channel === "inf:settings:hats:set") return row;
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const older = await connectClient(grant, { changes: [] });
  const current = await connectClient(grant, { changes: ["hats-stability"] });
  const olderRow = hatsSettingsSchema.omit({ stability: true }).strict();
  expect(olderRow.parse(await older.invoke("inf:settings:hats:get", []))).toEqual(DEFAULT_HATS);
  expect(olderRow.parse(await older.invoke("inf:settings:hats:set", [DEFAULT_HATS]))).toEqual(
    DEFAULT_HATS,
  );
  expect(await current.invoke("inf:settings:hats:get", [])).toEqual(row);
  at.events.emit("inf:settings:hats", row);
  const pushed = await older.push((push) => push.channel === "inf:settings:hats");
  expect(olderRow.parse(pushed.payload)).toEqual(DEFAULT_HATS);
  expect((await current.push((push) => push.channel === "inf:settings:hats")).payload).toEqual(row);
  await older.close();
  await current.close();
});
