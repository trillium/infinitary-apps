import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserFileRequest } from "@shared/browserFiles";
import { afterEach, expect, test, vi } from "vitest";
import { crewHostWorld, TASK } from "../../../tests/helpers/fork_crewHostWorld";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { FakePage, harness } from "../../../tests/helpers/taskBrowserStandIn";
import { asAView } from "../askedFromAView";
import { keptPagesIn } from "../browser/keptPages";
import { PrivateSites } from "../browser/privateSites";
import type { BrowserReturned } from "../browser/taskBrowserOptions";
import type { HostFileChooser } from "../host";
import { HomeBrowsers, PlacedBrowsers } from "../placed/placedBrowsers";
import type { HomeCrew } from "./fork_homeCrew";
import { lend, setHostedCrew } from "./fork_hostedCrew";

/**
 * The fork's hot swap plan (2026-12-30), part 6: a crewmate's conversation
 * opens in the crew host with its task browser "and behaves as it does today in
 * every other way". Its browser is read and driven here as the app does it, over
 * the real host, link and browser rules, with pages no engine draws.
 */

vi.setConfig({ testTimeout: 15_000 });

const worlds: ReturnType<typeof crewHostWorld>[] = [];
afterEach(async () => {
  lend("browsers", undefined);
  setHostedCrew(undefined);
  for (const each of worlds.splice(0)) await each.end();
});

function world() {
  const pages: FakePage[] = [];
  const crew = crewHostWorld({
    browser: {
      open: async (input) => {
        const page = new FakePage(input);
        pages.push(page);
        return page;
      },
    },
  });
  worlds.push(crew);
  const returned: BrowserReturned[] = [];
  /** The app's own browsers on `app`, as a start of the app makes them. */
  const browsersOf = (app: HomeCrew): HomeBrowsers => {
    setHostedCrew(app);
    const there = new PlacedBrowsers({
      devices: {
        ask: async () => {
          throw new Error("No other computer runs work here.");
        },
        onWorkDevice: () => () => {},
        version: () => undefined,
      },
      deviceOf: () => null,
      nameOf: (deviceId) => `the computer ${deviceId}`,
      note: () => {},
      onChange: () => {},
      onReturned: (_task, back) => returned.push(back),
    });
    const sites = new PrivateSites(join(crew.dataDir, "private-sites.json"));
    return lend("browsers", new HomeBrowsers(harness().browsers, there, sites));
  };
  const folder = scratchDir("infinitary-project-page-");
  mkdirSync(join(folder, "docs"));
  writeFileSync(join(folder, "docs", "index.html"), "<h1>Plan</h1>");
  return { ...crew, pages, returned, browsersOf, page: { folder, path: "docs/index.html" } };
}

test("the browser of a crewmate its host holds is opened, driven and read as one here, and a start of the app reads it again", async () => {
  const crew = world();
  const first = await crew.startApp();
  const browsers = crew.browsersOf(first);
  await crew.open(first);

  const opened = await browsers.openPage(TASK, crew.page);
  if (!opened.ok) throw new Error(opened.text);
  const [page] = crew.pages;
  expect(new URL(page?.current ?? "").pathname).toBe("/docs/index.html");
  await expect.poll(() => browsers.fact(TASK)?.state).toBe("open");
  expect(browsers.fact(TASK)).toMatchObject({ control: "captain", ...opened.handle });
  // It is this computer's: no word about it names another one.
  expect(browsers.fact(TASK)).not.toHaveProperty("computer");
  expect(await browsers.signInsView()).not.toHaveProperty("computers");
  // A page says its title after its address, and the view and the record read it then.
  await expect.poll(() => browsers.fact(TASK)).toMatchObject({ title: "Sign up" });
  // An answer from the host: by now it told everything its page's load changed.
  await browsers.places(TASK);
  if (page) page.pageTitle = "The plan, drawn";
  await expect.poll(() => browsers.fact(TASK)).toMatchObject({ title: "The plan, drawn" });

  await first.close();
  const second = await crew.startApp();
  const again = crew.browsersOf(second);
  await expect.poll(() => again.fact(TASK)).toMatchObject({ state: "open", ...opened.handle });

  expect(await again.stopByCaptain(TASK)).toEqual({ ok: true });
  expect(page?.closed).toBe(true);
  await expect.poll(() => again.fact(TASK)).toMatchObject({ state: "stopped", stopped: "captain" });
});

test("a file its page asks for is picked in the window the captain uses, here or on another computer", async () => {
  const crew = world();
  const app = await crew.startApp();
  const browsers = crew.browsersOf(app);
  await crew.open(app);
  const opened = await browsers.openPage(TASK, crew.page);
  if (!opened.ok) throw new Error(opened.text);
  const [page] = crew.pages;
  const chooser: HostFileChooser = { target: 7, multiple: false };

  const here: boolean[] = [];
  lend("pageHost", {
    open: async () => {
      throw new Error("This page is its host's.");
    },
    chooseFiles: async ({ multiple }) => {
      here.push(multiple);
      return ["/tickets/seat.pdf"];
    },
  });
  page?.opened.onFileChooser?.(chooser);
  await expect.poll(() => page?.effects.at(-1)).toBe("files 7 /tickets/seat.pdf");
  expect(here).toEqual([false]);

  const asked: [string, BrowserFileRequest["kind"]][] = [];
  browsers.filePicker = async (deviceId, request) => {
    asked.push([deviceId, request.kind]);
    return null;
  };
  await asAView(() => browsers.takeControl(TASK, opened.handle), { view: "studio" });
  page?.opened.onFileChooser?.(chooser);
  await expect.poll(() => asked).toEqual([["studio", "choose"]]);
  expect(here).toEqual([false]);
});

test("a page still open as its host lets the crewmate go is kept to be opened again", async () => {
  const crew = world();
  const app = await crew.startApp();
  const browsers = crew.browsersOf(app);
  await (await crew.open(app)).detach();
  const opened = await browsers.openPage(TASK, crew.page);
  expect(opened.ok).toBe(true);

  expect(await app.letGo(TASK)).toBe(true);
  expect(crew.pages[0]?.closed).toBe(true);
  const kept = keptPagesIn((task) => join(crew.paths.crewmatesDir, task)).read(TASK);
  expect(kept?.fact).toMatchObject({ state: "stopped", stopped: "gone", quit: true });
  expect(kept?.served?.folder).toBe(crew.page.folder);
});
