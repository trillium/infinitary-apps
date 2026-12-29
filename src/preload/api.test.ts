import { describe, expect, it } from "vitest";
import { createApi } from "./api";

const REASON = "This card changed before your press went; your words stay in its field.";

/** The window's API over an IPC that rejects every request as Electron does. */
function refusing() {
  return createApi(
    {
      invoke: async (channel) => {
        throw new Error(`Error invoking remote method '${channel}': Error: ${REASON}`);
      },
      on: () => {},
      off: () => {},
    },
    { pathForFile: () => "", pressForSound: () => {} },
  );
}

// FORK-612: a failed Got it, Done or Close drew Electron's "Error invoking remote method
// 'inf:cards:note-done': Error:" before its reason in the card's alert.
describe("a note's own button that fails", () => {
  it.each([
    ["no words", undefined],
    [
      "the words in the card's field",
      { answers: [{ name: "anything_else", values: [], changed: true, written: "Thanks" }] },
    ],
  ])("rejects with only the reason when the press carries %s", async (_carries, value) => {
    await expect(refusing().cards.noteDone("launch-note", undefined, value)).rejects.toMatchObject({
      message: REASON,
    });
  });
});
