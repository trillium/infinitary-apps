import { accessSync, constants } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { heldPlaywright } from "../scripts/held-playwright.ts";
import { journeyArguments } from "../scripts/journey-runs.ts";

// FORK-1263: on a Mac whose system pnpm is pnpm 12, the local Mac journey route's first round was
// refused by the load line ("The inherited hold does not belong to this running process group."),
// since pnpm 12 starts `pnpm exec playwright` in a process group of its own, outside the route's
// hold. Fixture: the parallel lane FORK-1220's refused run named, the route's own Playwright
// arguments, and a hold as the load wrapper sets it.
const files = [
  "tests/e2e/activity-runs.spec.ts",
  "tests/e2e/whats-new.spec.ts",
  "tests/e2e/window-size.spec.ts",
];
const held = { INFINITARY_LOAD_HOLD: "135eb6fe-44c5-4911-9423-4e5d417f9968" };

describe("a Playwright run's command", () => {
  it.skipIf(process.platform === "win32")(
    "under a load hold starts the project's own Playwright, with the arguments after exec playwright",
    () => {
      const [program, args] = heldPlaywright(
        journeyArguments(files, ["--grep", "@mac-only", "--workers", "2"]),
        held,
      );
      expect(program).toBe(resolve(__dirname, "../node_modules/.bin/playwright"));
      expect(() => accessSync(program, constants.X_OK)).not.toThrow();
      expect(args).toEqual([
        "test",
        "--no-deps",
        "--retries",
        "0",
        "--max-failures",
        "1",
        "--grep",
        "@mac-only",
        "--workers",
        "2",
        ...files,
      ]);
    },
  );

  it("with no hold, as in CI, still goes through pnpm exec", () => {
    expect(heldPlaywright(journeyArguments(files), {})).toEqual([
      "pnpm",
      [
        "exec",
        "playwright",
        "test",
        "--no-deps",
        "--retries",
        "0",
        "--max-failures",
        "1",
        ...files,
      ],
    ]);
  });
});
