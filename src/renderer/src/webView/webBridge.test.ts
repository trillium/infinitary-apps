import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openInThisBrowser } from "./webBridge";

/**
 * INA-441's plan, part web-view-sign-in: a page's Open link opens the
 * address in the page's own browser, in a new tab, from the press itself.
 */
describe("a page opening an address in its own browser", () => {
  const open = vi.fn();
  beforeEach(() => {
    open.mockReset();
    vi.stubGlobal("window", { open });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("opens an https address in a new tab and cuts the tab's handle back to the page", () => {
    const tab = { opener: "the page" } as unknown as Window;
    open.mockReturnValue(tab);
    const page =
      "https://claude.com/cai/oauth/authorize?code=true&redirect_uri=https%3A%2F%2Fplatform.claude.com%2Foauth%2Fcode%2Fcallback";
    expect(openInThisBrowser(page)).toEqual({ ok: true });
    expect(open).toHaveBeenCalledWith(page, "_blank");
    expect(tab.opener).toBeNull();
  });

  it("refuses an address the window refuses, and opens nothing", () => {
    for (const refused of ["javascript:alert(1)", "file:///etc/passwd", "http://example.com/"])
      expect(openInThisBrowser(refused)).toEqual({ ok: false, refused: true });
    expect(open).not.toHaveBeenCalled();
  });

  it("throws when the browser blocks the tab, so the sign-in step that asked can say so", () => {
    open.mockReturnValue(null);
    expect(() => openInThisBrowser("https://claude.com/x")).toThrow("did not open a new tab");
  });
});
