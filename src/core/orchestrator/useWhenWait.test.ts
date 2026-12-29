import { englishOf } from "@shared/i18n/said";
import { placementUseWhenWait } from "@shared/placement";
import { describe, expect, it } from "vitest";
import { limitWaitFor } from "./useOnHold";

/** FORK-223 part rules-engine: with nothing allowed the task waits and says until when. */
describe("the wait Use when leaves a task", () => {
  const clock = new Date(2026, 7, 18, 12, 0).getTime();
  const core = {
    options: { repos: { projectOf: () => ({ name: "Site" }) } },
    now: () => clock,
  } as never;
  const record = { repoId: "r", projectId: "p" } as never;

  it("names the moment the rules next allow it, as a time of day", () => {
    const until = new Date(2026, 7, 18, 23, 0).getTime();
    const wait = limitWaitFor(core, record, { useWhenOnly: true, useWhenUntil: until }, clock);
    expect(wait?.kind).toBe("model");
    expect(wait?.words).toMatch(
      /^Waiting: no account it could use is allowed to run this by its Use when rules until 11:00 PM\. It starts by itself then\.$/,
    );
  });

  it("names a moment on another day by its day count and time of day", () => {
    const until = new Date(2026, 7, 19, 23, 0).getTime();
    const wait = limitWaitFor(core, record, { useWhenOnly: true, useWhenUntil: until }, clock);
    expect(wait?.words).toBe(
      "Waiting: no account it could use is allowed to run this by its Use when rules until 11:00 PM, 1 day from now. It starts by itself then.",
    );
  });

  it("says it starts once one is allowed when no clock decides it", () => {
    const wait = placementUseWhenWait(undefined, clock);
    expect(englishOf(wait.said as never)).toBe(
      "Waiting: no account it could use is allowed to run this by its Use when rules right now. It starts by itself once one is.",
    );
  });

  it("says Use on's own words when only Use on keeps it out", () => {
    const wait = limitWaitFor(core, record, { useOnOnly: true }, clock);
    expect(wait?.words).toContain("Use on");
  });
});
