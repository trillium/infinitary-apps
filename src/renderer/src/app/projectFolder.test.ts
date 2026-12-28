import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WEB_VIEW_PAGE_ATTRIBUTE } from "../webView/webViewPage";
import { pickProjectFolder } from "./projectFolder";

/**
 * FORK-148: a folder starter or a card's Choose folder pressed in the web view
 * said "Could not open the folder picker. Please try again.", which no retry
 * can change from a browser. The page says the picker is not available there
 * and never asks for it.
 */
describe("pickProjectFolder", () => {
  const chooseFolder = vi.fn<() => Promise<string | null>>();

  beforeEach(() => {
    chooseFolder.mockReset();
    vi.stubGlobal("window", { infinitary: { app: { chooseFolder } } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("says the folder picker is not available in a web view page and does not open it", async () => {
    vi.stubGlobal("document", {
      documentElement: { hasAttribute: (name: string) => name === WEB_VIEW_PAGE_ATTRIBUTE },
    });
    expect(await pickProjectFolder()).toEqual({
      kind: "refused",
      text: "The folder picker is not available in the web view. Use Infinitary on the computer that serves it.",
    });
    expect(chooseFolder).not.toHaveBeenCalled();
  });

  it("opens the folder picker in the window", async () => {
    vi.stubGlobal("document", { documentElement: { hasAttribute: () => false } });
    chooseFolder.mockResolvedValueOnce(null);
    expect(await pickProjectFolder()).toEqual({ kind: "cancelled" });
    expect(chooseFolder).toHaveBeenCalledTimes(1);
  });
});
