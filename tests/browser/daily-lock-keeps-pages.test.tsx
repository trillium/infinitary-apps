import type { DailyLockState } from "@shared/dailyLock";
import type { PersonalExtensionView } from "@shared/personal/manifest";
import { frameMountUrl } from "@shared/plugins/frameDocument";
import { expect, test } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * FORK-1661, the plan's "crew, automations and connected programs keep running"
 * under the daily lock (docs/daily-lock.md): the window draws only the cover, and
 * every docked panel's page runs on behind it, out of reach, and comes back as it
 * was. A confirmation made on another screen arrives as the home's push.
 */

function panel(id: string, title: string, x: "left" | "right"): PersonalExtensionView {
  return {
    id,
    source: "yours",
    by: null,
    title,
    placement: { x, y: "top" },
    order: 0,
    size: "content",
    present: true,
    ownPresence: false,
    moves: false,
    running: false,
    reads: [],
    sql: [],
    panel: null,
    frame: { version: "0123456789abcdef" },
    server: null,
    cardViews: [],
    cards: {},
    header: [],
    commands: [],
    error: null,
  };
}

const PANELS = [
  panel("reading-list", "Reading list", "left"),
  panel("standup", "Standup", "right"),
];
const IDS = PANELS.map((view) => view.id);

const frameOf = (id: string) =>
  document.querySelector<HTMLIFrameElement>(`[data-side-panel="${id}"] iframe[data-frame-mount]`);
const inRail = () => document.activeElement?.closest("[data-rail]") ?? null;

/** What a panel page holds that a reload loses: a mark of its document and a typed word. */
async function markPage(frame: HTMLIFrameElement, mark: string): Promise<void> {
  await commands.evaluateInFrame(
    { title: frame.title },
    `(mark) => { window.__mark = mark; document.body.innerHTML = '<input id="t">'; document.getElementById('t').value = mark; }`,
    mark,
  );
}

async function readPage(frame: HTMLIFrameElement): Promise<{ mark: string; typed: string }> {
  return (await commands.evaluateInFrame(
    { title: frame.title },
    `() => ({ mark: String(window.__mark), typed: document.getElementById('t')?.value ?? '' })`,
  )) as { mark: string; typed: string };
}

const day = (locked: boolean): DailyLockState => ({
  on: true,
  locked,
  confirmed: !locked,
  day: "2026-12-24",
  nextChangeAt: Date.now() + 3_600_000,
});

const cover = () => document.querySelector("[data-daily-lock]");

test("the lock keeps every docked panel's page behind its cover, and another screen's confirmation opens the window", async () => {
  const home = subscribed(freshHome());
  const mountAnswer = home["inf:frames:mount"];
  if (typeof mountAnswer !== "function") throw new Error("the fresh home answers every mount");
  let state = day(false);
  const bridge = fakeBridge({ ...home, "inf:plugins:personal:list": { extensions: PANELS } });
  bridge.answer("inf:daily-lock:get", () => state);
  let mounts = 0;
  bridge.answer("inf:frames:mount", (request) => {
    if (request.kind !== "panel" || request.panel.source === "builtin") return mountAnswer(request);
    mounts += 1;
    const mountId = `panel-${mounts}`;
    return { mountId, url: frameMountUrl(mountId) } as ReturnType<typeof mountAnswer>;
  });
  // No stand-in page answers the frame watchdog, so main holds its answer and no
  // frame is mounted again for want of one (./panel-settings-keeps-pages.test.tsx).
  bridge.answer("inf:frames:alive", () => new Promise(() => {}));
  const unmounted: string[] = [];
  bridge.answer("inf:frames:unmount", (mountId) => {
    unmounted.push(String(mountId));
    return { ok: true };
  });
  await openSize();
  await openWindow(bridge);
  await expect.poll(() => IDS.every((id) => frameOf(id)?.name)).toBe(true);
  // The dev build's StrictMode asks for each first mount twice and releases one at once.
  await new Promise((resolve) => setTimeout(resolve, 500));
  const before = IDS.map((id) => ({ id, frame: frameOf(id) as HTMLIFrameElement }));
  for (const { id, frame } of before) await markPage(frame, id);
  const unmountedBefore = unmounted.length;

  state = day(true);
  bridge.push("inf:daily-lock:changed", state);
  await expect.poll(cover).not.toBeNull();
  expect(document.querySelector("[data-topbar]")).toBeNull();
  for (const rail of document.querySelectorAll<HTMLElement>("[data-rail]")) {
    expect(rail.inert).toBe(true);
    expect(getComputedStyle(rail).visibility).toBe("hidden");
  }
  for (const key of ["{Tab}", "{Tab}", "{F6}", "{F6}"]) {
    await userEvent.keyboard(key);
    expect(inRail()).toBeNull();
  }

  state = day(false);
  bridge.push("inf:daily-lock:changed", state);
  await expect.poll(cover).toBeNull();
  await expect.element(page.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
  for (const { id, frame } of before) {
    expect(frameOf(id)).toBe(frame);
    expect(await readPage(frame)).toEqual({ mark: id, typed: id });
  }
  expect(unmounted.slice(unmountedBefore)).toEqual([]);
  expect(bridge.requests("inf:daily-lock:confirm")).toEqual([]);
}, 60_000);
