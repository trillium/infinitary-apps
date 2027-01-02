import { describe, expect, it } from "vitest";
import { usedAnywayWords } from "./fork_useAnywayWords";

/**
 * FORK-1915 (docs/use-when.md, "Use anyway"): a pass is for the work it was
 * pressed for alone, so the account's row says whose work that is.
 */
describe("the account row's words for Use anyway", () => {
  const until = new Date(2026, 11, 28, 13, 20).getTime();
  const words = (...passes: NonNullable<Parameters<typeof usedAnywayWords>[0]>) =>
    usedAnywayWords(passes, (key) => key.replace("INF", "apps"));

  it("names the first mate and one task by its key as the window draws it", () => {
    const said = words(
      { for: { taskId: "t1" }, taskKey: "INF-12", until },
      { for: "firstmate", until },
    );
    expect(said?.tag).toMatch(/^used anyway by your first mate and apps-12 until /);
    expect(said?.why).toMatch(
      /^You chose Use anyway for your first mate and apps-12: its rules are passed over for that work alone until /,
    );
  });

  it("counts several tasks in the tag and names each in Why this account", () => {
    const said = words(
      { for: { taskId: "t1" }, taskKey: "INF-12", until },
      { for: { taskId: "t2" }, taskKey: "INF-15", until },
    );
    expect(said?.tag).toMatch(/^used anyway by 2 tasks until /);
    expect(said?.why).toMatch(/^You chose Use anyway for apps-12 and apps-15: /);
  });
});
