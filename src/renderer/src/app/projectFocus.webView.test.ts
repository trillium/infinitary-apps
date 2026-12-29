import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WEB_VIEW_PAGE_ATTRIBUTE } from "../webView/webViewPage";

// FORK-494, the captain's ask for "filtered or per-project card lists in the
// web view": a web view page's project pill filters that page alone, as the
// phone's Filter does (docs/project-focus.md, "In the web view"). Its pick is
// kept in the browser across a reload and never written to the computer's
// layout, so the Mac's window and another browser keep their own.

vi.mock("../plugins/reads/appExecutor", () =>
  import("./projectFocusTestKit").then((kit) => kit.appExecutorStandIn()),
);

const KEPT = "infinitary.webView.projectFocus";

/** The browser's page storage for the served address, as a tab reads it. */
function pageStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

/** A page the web view's bridge marked as served to a browser. */
function webViewPage() {
  vi.stubGlobal("document", {
    documentElement: { hasAttribute: (name: string) => name === WEB_VIEW_PAGE_ATTRIBUTE },
  });
}

/** One load of the page: the window's own modules, read fresh as a reload reads them. */
async function load() {
  const focus = await import("./projectFocus");
  const { railStore } = await import("../plugins/railStore");
  const kit = await import("./projectFocusTestKit");
  focus.projectFocus.subscribe(() => {});
  const site = kit.project("project-site", "SITE", "Website");
  const app = kit.project("project-app", "APP", "Mobile app");
  kit.showBoard([site, app]);
  return { focus, railStore };
}

let storage: ReturnType<typeof pageStorage>;
let setLayout: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.resetModules();
  storage = pageStorage();
  vi.stubGlobal("localStorage", storage);
  setLayout = vi.fn(async () => ({}));
  vi.stubGlobal("window", { infinitary: { settings: { setLayout } } });
  webViewPage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a web view page's project focus", () => {
  it("holds a pick on the page's pill, kept in the browser and never written to the layout", async () => {
    const { focus, railStore } = await load();
    focus.projectFocus.pick("project-site");
    expect(focus.projectFocus.state().focus).toBe("project-site");
    expect(storage.getItem(KEPT)).toBe("project-site");
    expect(railStore.focusedProject()).toBeNull();
    expect(setLayout).not.toHaveBeenCalled();
  });

  it("keeps the pick across a reload of the page", async () => {
    (await load()).focus.projectFocus.pick("project-app");
    vi.resetModules();
    const { focus } = await load();
    expect(focus.projectFocus.state().focus).toBe("project-app");
  });

  it("moves with no focus the computer's layout names", async () => {
    const { focus, railStore } = await load();
    railStore.hydrate({
      collapsedPanels: {},
      hiddenPanels: {},
      placements: {},
      focusedProjectId: "project-app",
    });
    expect(focus.projectFocus.state().focus).toBeNull();
  });

  it("lets go of the kept pick at All projects", async () => {
    const { focus } = await load();
    focus.projectFocus.pick("project-site");
    focus.projectFocus.pick(null);
    expect(focus.projectFocus.state().focus).toBeNull();
    expect(storage.getItem(KEPT)).toBeNull();
  });
});
