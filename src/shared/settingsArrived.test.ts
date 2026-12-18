import { describe, expect, it } from "vitest";
import { settingsArrivedHere } from "./events";

// Intent: FORK-737 part 1 - words open a sign-in or a link in the one window they came from, never in every open window.
describe("settingsArrivedHere", () => {
  const home = { role: "home" };
  const viewA = { role: "view", deviceId: "mac-a" };
  const viewB = { role: "view", deviceId: "mac-b" };

  it("opens the first mate's own computer's window for a home arrival, and no paired window", () => {
    expect(settingsArrivedHere({ kind: "home" }, home)).toBe(true);
    expect(settingsArrivedHere({ kind: "home" }, viewA)).toBe(false);
  });

  it("opens only the paired computer the arrival names", () => {
    const to = { kind: "computer", id: "mac-a" } as const;
    expect(settingsArrivedHere(to, viewA)).toBe(true);
    expect(settingsArrivedHere(to, viewB)).toBe(false);
    expect(settingsArrivedHere(to, home)).toBe(false);
  });
});
