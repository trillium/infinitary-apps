import { WEB_VIEW_OFF } from "@shared/webViewSetting";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { linkAddress, WebViewSectionView, webViewWords } from "./WebViewSection";

describe("the web view's words in Settings", () => {
  const on = {
    ...WEB_VIEW_OFF,
    on: true,
    addresses: ["127.0.0.1:47624", "100.101.102.103:47624"],
  };

  it("describes the switch when it is off", () => {
    expect(webViewWords(WEB_VIEW_OFF)).toMatch(/\S/);
  });

  it("names where it listens and what a page may do", () => {
    const watch = webViewWords({ ...on, reach: "watch" });
    const full = webViewWords({ ...on, reach: "full" });
    expect(watch).toContain("100.101.102.103:47624");
    expect(full).toContain("100.101.102.103:47624");
    expect(watch).not.toBe(full);
  });

  it("says why it did not start", () => {
    expect(webViewWords({ ...WEB_VIEW_OFF, problem: "port in use" })).toContain("port in use");
  });

  it("names a link by its host and port, bracketing an IPv6 one", () => {
    expect(linkAddress("http://100.101.102.103:47624/#token=a")).toBe("100.101.102.103:47624");
    expect(linkAddress("http://[fd7a:115c:a1e0::5]:47624/#token=a")).toBe(
      "[fd7a:115c:a1e0::5]:47624",
    );
    expect(linkAddress("not a link")).toBe("not a link");
  });
});

describe("the web view section's reach pick", () => {
  const draw = (state: Parameters<typeof WebViewSectionView>[0]["state"]) =>
    renderToStaticMarkup(
      <WebViewSectionView
        state={state}
        saving={false}
        error={null}
        onSwitch={() => {}}
        onReach={() => {}}
        onKeyless={() => {}}
      />,
    );

  it("marks the saved reach pressed, whether or not it listens", () => {
    const markup = draw({ ...WEB_VIEW_OFF, savedReach: "full" });
    expect(markup).toMatch(/data-web-view-reach="full"[^>]*/);
    expect(markup).toMatch(/aria-pressed="true"[^>]*data-web-view-reach="full"/);
    expect(markup).toMatch(/aria-pressed="false"[^>]*data-web-view-reach="watch"/);
  });

  it("says the web view is a command's when the window sits beside one", () => {
    expect(draw({ ...WEB_VIEW_OFF, beside: true })).toContain("data-web-view-beside");
    expect(draw(WEB_VIEW_OFF)).not.toContain("data-web-view-beside");
  });
});
