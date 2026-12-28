import { describe, expect, it } from "vitest";
import { runAppRead } from "./appReads";

// Intent: the first mate answers a task browser's question on the captain's words (FORK-737 part 2), which needs the open browser's handle and the question's number.
describe("the tasks.browser read", () => {
  const dispatchWith = (browser: unknown) =>
    ((channel: string, args: unknown[]) => {
      if (channel !== "inf:tasks:detail" || args[0] !== "t1")
        throw new Error(`Unexpected request ${channel}`);
      return Promise.resolve({ browser });
    }) as never;

  it("serves the handle, who holds it and the question it asks, never its page", async () => {
    const answer = await runAppRead(
      dispatchWith({
        state: "open",
        site: "example.com",
        url: "https://example.com/secret-path",
        title: "A private page",
        session: "s-1",
        generation: 2,
        control: "captain",
        ask: { id: 7, kind: "passkey", site: "example.com" },
      }),
      "tasks.browser",
      { id: "t1" },
    );
    expect(JSON.parse(answer).value).toEqual({
      browser: {
        state: "open",
        site: "example.com",
        session: "s-1",
        generation: 2,
        control: "captain",
        ask: { id: 7, kind: "passkey", site: "example.com" },
      },
    });
  });

  it("says there is no browser when the task has none", async () => {
    const answer = await runAppRead(dispatchWith(undefined), "tasks.browser", { id: "t1" });
    expect(JSON.parse(answer).value).toEqual({ browser: null });
  });
});
