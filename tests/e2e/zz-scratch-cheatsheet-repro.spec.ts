import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { appPathsFor } from "../../src/core/paths";
import { scratchDir } from "../helpers/scratchDirs";
import { type LaunchedApp, launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { commandSearch, pressWindowKey } from "./windowKeys";

// Throwaway diagnostic for a branch's journeys request, never merged.

/** Tall personal panels on a rail, so the rail holds as many panels as a lived-in window. */
function seedTall(userDataDir: string, count: number, side: "left" | "right"): void {
  const workspace = appPathsFor(userDataDir).personalWorkspaceDir;
  for (let index = 0; index < count; index++) {
    const dir = join(workspace, `tall-${side}-${index}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "panel.tsx"),
      `import type { PanelProps } from "@firstmate/contracts";
export default function Panel(_props: PanelProps) {
  return <div>{Array.from({ length: 12 }, (_, i) => <div key={i}>Line ${index} row {i}</div>)}</div>;
}
`,
    );
    writeFileSync(
      join(dir, "manifest.json"),
      JSON.stringify({
        title: `Tall ${side} ${index}`,
        placement: { x: side, y: "top" },
        order: index,
        presence: { always: true },
      }),
    );
  }
}

async function state(page: Page) {
  return page.evaluate(() => {
    const node = document.querySelector<HTMLElement>('[data-side-panel="cursorless"]');
    const rail = document.querySelector<HTMLElement>('[data-rail="right"]');
    const panels = rail
      ? [...rail.querySelectorAll<HTMLElement>("[data-side-panel]")].map((one) => {
          const flags = [
            one.hidden ? "H" : "",
            one.hasAttribute("data-side-panel-off-rail") ? "O" : "",
            one.hasAttribute("data-side-panel-folded") ? "F" : "",
            one.hasAttribute("data-side-panel-collapsed") ? "C" : "",
          ].join("");
          return `${one.getAttribute("data-side-panel")}${flags ? `:${flags}` : ""}`;
        })
      : [];
    const frames = [...document.querySelectorAll<HTMLIFrameElement>("iframe")].length;
    if (!node) return JSON.stringify({ cursorless: "absent", panels, frames });
    const frame = node.querySelector("iframe");
    return JSON.stringify({
      hidden: node.hidden,
      offRail: node.hasAttribute("data-side-panel-off-rail"),
      collapsed: node.hasAttribute("data-side-panel-collapsed"),
      header: node.querySelector("header")?.textContent?.slice(0, 80) ?? null,
      body: frame
        ? `iframe ${frame.getAttribute("data-frame-mount")?.slice(0, 8)} drawn=${frame.hasAttribute("data-frame-drawn")} steady=${frame.hasAttribute("data-frame-steady")}`
        : (node.querySelector("[data-frame-mount-failed]")?.getAttribute("data-frame-mount-failed") ??
          (node.querySelector("[data-frame-mount-pending]")
            ? "pending"
            : node.querySelector("[data-frame-mount-unresponsive]")
              ? "unresponsive"
              : "none")),
      panels,
      frames,
      more: !!document.querySelector('[data-rail="right"] [data-rail-more]'),
    });
  });
}

const onRail = (page: Page) =>
  page.evaluate(() => {
    const node = document.querySelector<HTMLElement>('[data-side-panel="cursorless"]');
    return !!node && !node.hidden && !node.hasAttribute("data-side-panel-off-rail");
  });

type Mode = {
  name: string;
  collapse: boolean;
  cycles: number;
  /** Seconds the window rests in Settings with the switch off, before it goes on. */
  restOff?: number;
  /** Seconds the window rests in Settings with the switch on, before Escape leaves. */
  restOn?: number;
  tall?: number;
  /** The window is another computer's, joined to the first mate's as Settings, Devices joins them. */
  view?: boolean;
};

const MODES: Mode[] = [
  { name: "expanded-leave-at-once", collapse: false, cycles: 3 },
  { name: "collapsed-leave-at-once", collapse: true, cycles: 3 },
  { name: "view-expanded-leave-at-once", collapse: false, cycles: 3, view: true },
  { name: "view-collapsed-leave-at-once", collapse: true, cycles: 3, view: true },
  { name: "view-expanded-rest-off", collapse: false, cycles: 2, restOff: 20, view: true },
];

/** The first mate on one app and its window on a second, joined (tests/e2e/hats-view.spec.ts). */
async function joined(): Promise<{ pro: LaunchedApp; air: LaunchedApp }> {
  const pro = await launchApp({
    userDataDir: scratchDir("infinitary-repro-home-"),
    withMockProvider: true,
    hats: true,
    env: { INFINITARY_DEVICE_NAME: "MacBook Pro" },
  });
  const air = await launchApp({
    userDataDir: scratchDir("infinitary-repro-window-"),
    env: { INFINITARY_DEVICE_NAME: "MacBook Air" },
  });
  const invite = await pro.page.evaluate(() => window.infinitary.devices.invite({ kind: "mac" }));
  await air.page.evaluate((link) => {
    void window.infinitary.devices.join(link);
  }, invite.link);
  await expect(air.page.locator("[data-remote-control]")).toHaveAttribute(
    "data-remote-control",
    "in-reach",
    { timeout: 30_000 },
  );
  return { pro, air };
}

for (const mode of MODES) {
  test(`repro: cheatsheet switch off and on (${mode.name})`, async () => {
    test.setTimeout(420_000);
    const logPath = test.info().outputPath("evidence", `${mode.name}.log`);
    mkdirSync(dirname(logPath), { recursive: true });
    const log = (line: string) => {
      const stamped = `${new Date().toISOString()} [${mode.name}] ${line}`;
      appendFileSync(logPath, `${stamped}\n`);
      console.log(stamped);
    };
    const picture = (name: string) => test.info().outputPath("evidence", `${mode.name}-${name}.png`);
    let app: LaunchedApp["app"];
    let page: LaunchedApp["page"];
    let close: () => Promise<void>;
    if (mode.view) {
      const { pro, air } = await joined();
      ({ app, page } = air);
      close = async () => {
        await air.close();
        await pro.close();
      };
    } else {
      const userDataDir = scratchDir("infinitary-repro-");
      if (mode.tall) seedTall(userDataDir, mode.tall, "right");
      ({ app, page, close } = await launchApp({
        userDataDir,
        withMockProvider: true,
        hats: true,
      }));
    }
    page.on("console", (msg) => {
      const text = msg.text();
      if (/rail|panel|frame|mount|cheatsheet|cursorless|refus|declared/i.test(text))
        log(`console ${msg.type()}: ${text.slice(0, 400)}`);
    });
    const results: string[] = [];
    try {
      await resizeWindow(app, page, { width: 1600, height: 1000 });
      await expect.poll(() => onRail(page), { timeout: 90_000 }).toBe(true);
      if (mode.collapse) {
        await page
          .locator('[data-side-panel="cursorless"] header [data-side-panel-chevron]')
          .click();
        await expect(page.locator('[data-side-panel="cursorless"]')).toHaveAttribute(
          "data-side-panel-collapsed",
          "",
        );
      }
      await page.waitForTimeout(3_000);
      log(`start ${await state(page)}`);
      await page.screenshot({ path: picture("start") });
      const row = page.locator('[data-setting="cursorless-cheatsheet"]');
      for (let cycle = 1; cycle <= mode.cycles; cycle++) {
        await pressWindowKey(app, "k", ["meta"]);
        await commandSearch(page).field.fill("keyboard");
        await pressWindowKey(app, "Enter");
        await expect(row).toBeVisible();
        await row.getByRole("switch").click();
        await expect(row.getByRole("switch")).not.toBeChecked();
        await expect.poll(() => onRail(page)).toBe(false);
        log(`cycle ${cycle} off ${await state(page)}`);
        if (mode.restOff) await page.waitForTimeout(mode.restOff * 1000);
        await row.getByRole("switch").click();
        const on = Date.now();
        await expect(row.getByRole("switch")).toBeChecked();
        for (let i = 0; i < 6; i++) {
          log(`cycle ${cycle} in settings +${Date.now() - on}ms onRail=${await onRail(page)} ${await state(page)}`);
          await page.waitForTimeout(250);
        }
        if (mode.restOn) {
          await page.waitForTimeout(mode.restOn * 1000);
          log(`cycle ${cycle} rested on +${Date.now() - on}ms ${await state(page)}`);
        }
        await pressWindowKey(app, "Escape");
        await expect(row).toHaveCount(0);
        const leftAt = Date.now();
        let back = -1;
        for (let i = 0; i < 120; i++) {
          if (await onRail(page)) {
            back = Date.now();
            break;
          }
          if (i % 8 === 0) log(`cycle ${cycle} +${Date.now() - on}ms ${await state(page)}`);
          await page.waitForTimeout(250);
        }
        await page.waitForTimeout(1_000);
        const result =
          back < 0
            ? `cycle ${cycle} never back within 30 s of leaving`
            : `cycle ${cycle} back ${back - on} ms after on, ${back - leftAt} ms after leaving`;
        results.push(result);
        log(`${result} ${await state(page)}`);
        await page.screenshot({ path: picture(`cycle${cycle}`) });
        if (back < 0) {
          // A press after a rest: does a page born again bring it back?
          await page.mouse.move(800, 500);
          await page.mouse.move(820, 520);
          for (let i = 0; i < 20; i++) {
            if (await onRail(page)) break;
            await page.waitForTimeout(250);
          }
          log(`cycle ${cycle} after a pointer move ${await state(page)}`);
        }
      }
    } finally {
      log(`results: ${results.join(" | ")}`);
      await close();
    }
    const slow = results.filter((one) => {
      const leaving = /, (\d+) ms after leaving/.exec(one);
      return one.includes("never") || (leaving !== null && Number(leaving[1]) > 3_000);
    });
    expect(slow).toEqual([]);
  });
}
