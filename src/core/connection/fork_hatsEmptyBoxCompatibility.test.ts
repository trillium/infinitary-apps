import { DEFAULT_HATS, hatsSettingsSchema } from "@shared/hats";
import { expect, it } from "vitest";
import { connectClient } from "../../../tests/helpers/connectionClient";
import { home } from "../../../tests/helpers/connectionHome";
import type { CoreDispatch } from "../dispatcher";

// FORK-860, approved part empty-box-hats (hats-empty-box-answers.md): a view or phone from before
// the empty-box hats reads the hats row strictly, so it is never answered or pushed their switch or
// answers and keeps the rest of the row; a view naming the change reads them.
it("leaves the empty-box switch and answers out of the hats row for a view without the change", async () => {
  const row = {
    ...DEFAULT_HATS,
    stability: "balanced" as const,
    emptyBoxes: false,
    noHintBox: "tag" as const,
    hatWrites: "message-boxes" as const,
  };
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:settings:hats:get" || channel === "inf:settings:hats:set") return row;
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const older = await connectClient(grant, { changes: ["hats-stability"] });
  const current = await connectClient(grant, {
    changes: ["hats-stability", "hats-empty-box-answers"],
  });
  const olderRow = hatsSettingsSchema
    .omit({ emptyBoxes: true, noHintBox: true, hatWrites: true })
    .strict();
  const kept = { ...DEFAULT_HATS, stability: "balanced" };
  expect(olderRow.parse(await older.invoke("inf:settings:hats:get", []))).toEqual(kept);
  expect(olderRow.parse(await older.invoke("inf:settings:hats:set", [DEFAULT_HATS]))).toEqual(kept);
  expect(await current.invoke("inf:settings:hats:get", [])).toEqual(row);
  at.events.emit("inf:settings:hats", row);
  const pushed = await older.push((push) => push.channel === "inf:settings:hats");
  expect(olderRow.parse(pushed.payload)).toEqual(kept);
  expect((await current.push((push) => push.channel === "inf:settings:hats")).payload).toEqual(row);
  await older.close();
  await current.close();
});
