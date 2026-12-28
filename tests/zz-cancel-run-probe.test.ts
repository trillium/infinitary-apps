import { expect, it } from "vitest";

it("fails on purpose so the pull request run's watcher has a failed test to cancel on", () => {
  expect(1).toBe(2);
});
