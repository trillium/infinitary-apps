import { describe, expect, it } from "vitest";
import type { ScreenView } from "../devices/screens";
import { screenNamed } from "./screenshotTool";

// Source: review of FORK-1873's page screens: a web view page is listed on its browser's computer,
// and screenshot by a computer's name must keep taking that computer's window, as it did before.
const row = (screen: string, kind: ScreenView["kind"], since: number): ScreenView => ({
  screen,
  on: "MacBook",
  kind,
  card: null,
  visible: true,
  since,
});

describe("the screen a picture's word names", () => {
  it("takes the computer's window by its name though a page there is newer, and the page by its own id", () => {
    const screens = [row("page-chrome", "browser", 20), row("window-mac", "window", 10)];
    expect(screenNamed(screens, "macbook").screen).toBe("window-mac");
    expect(screenNamed(screens, "page-chrome").screen).toBe("page-chrome");
  });

  it("says a computer that shows pages alone has none to picture", () => {
    expect(() => screenNamed([row("page-chrome", "browser", 20)], "macbook")).toThrow(
      /pages in a browser alone/,
    );
  });
});
