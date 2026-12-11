import * as m from "@shared/i18n/messages.generated";
import type { UpdateStatus } from "@shared/update";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { UpdateStepButtons } from "../../src/renderer/src/app/UpdateStepView";
import { updateStep } from "../../src/renderer/src/app/updateStep";
import { ROW_GAP, SECTION_GAP, SettingRow } from "../../src/renderer/src/settings/settingRows";
import { VersionRowView } from "../../src/renderer/src/settings/VersionRow";
import "../../src/renderer/src/design/styles.css";
import "../../src/renderer/src/settings/settingsScreen.css";

// Source: the captain's ask that phones be fine in the web view (FORK-30, part fit-phone-width): a
// Mobile Safari run at 402 px showed a row's words squeezed to a 20 px column beside a wide field.
async function draw(width: number, node: ReactNode) {
  // Every test queries the document, so an earlier test's rows must be gone before the next draws.
  document.body.replaceChildren();
  const host = document.createElement("div");
  host.style.width = `${width}px`;
  document.body.append(host);
  createRoot(host).render(node);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

const WORDS = "The model id the endpoint serves, such as qwen3:8b.";

test("at a phone's width a row's control wraps below its words instead of squeezing them", async () => {
  await page.viewport(402, 874);
  await draw(
    362,
    <SettingRow
      id="model"
      title="Model"
      description={<span data-words="">{WORDS}</span>}
      control={<input data-field="" style={{ width: 288 }} />}
    />,
  );
  const words = document.querySelector<HTMLElement>("[data-words]")?.getBoundingClientRect();
  const field = document.querySelector<HTMLElement>("[data-field]")?.getBoundingClientRect();
  if (!words || !field) throw new Error("The row did not draw");
  expect(words.width).toBeGreaterThan(150);
  expect(field.top).toBeGreaterThanOrEqual(words.bottom);
});

test("at a Mac window's width the control stays beside the words", async () => {
  await page.viewport(960, 640);
  await draw(
    900,
    <SettingRow
      id="model"
      title="Model"
      description={<span data-words="">{WORDS}</span>}
      control={<input data-field="" style={{ width: 700 }} />}
    />,
  );
  const words = document.querySelector<HTMLElement>("[data-words]")?.getBoundingClientRect();
  const field = document.querySelector<HTMLElement>("[data-field]")?.getBoundingClientRect();
  if (!words || !field) throw new Error("The row did not draw");
  expect(field.left).toBeGreaterThanOrEqual(words.right);
});

// Source: a Mobile Safari run at 402 px measured General's Version card ending 7 px past the
// other cards: its title and both update buttons sat on one line wider than the column, and the
// column grew to hold it (filed from the captain's ask that phones be fine in the web view).
// The update the web view's run offered: a newer stable version, installed by a Homebrew command.
const OFFERED: UpdateStatus = {
  currentVersion: "0.1.30",
  channel: "stable",
  latestVersion: "0.1.31",
  updateAvailable: true,
  releaseUrl: null,
  upgradeCommand: "brew update && brew upgrade --cask infinitary-labs/tap/infinitary",
};

// The same version offered to a copy that installs it itself and restarts, whose two buttons,
// Check for updates and Update and restart, are wider than the row's words at 360 px.
const INSTALLS: UpdateStatus = { ...OFFERED, install: { asksPassword: false, restarts: true } };

// The read found the running version is the newest, so Check for updates stands alone.
const CURRENT: UpdateStatus = { ...OFFERED, latestVersion: "0.1.30", updateAvailable: false };

// Null is the moment before the app's first update read answers, when the row has no control.
function generalEnd(status: UpdateStatus | null = OFFERED): ReactNode {
  const step = updateStep(status, {
    checking: false,
    busy: false,
    problem: null,
    later: null,
    now: Date.now(),
  });
  return (
    // General's end: the local model's rows in a column (LocalSeatSection.tsx), then the
    // Version section's grid of rows (GeneralTab.tsx).
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: ROW_GAP }}>
        <SettingRow
          id="model"
          title="Model"
          description={WORDS}
          control={<input style={{ width: 288 }} />}
        />
      </div>
      <div style={{ marginTop: SECTION_GAP, display: "grid", gap: ROW_GAP }}>
        <VersionRowView
          releaseNotes={{ version: "0.1.30", name: "stable 0.1.30", notes: [] }}
          running="0.1.30"
          update={{
            line: null,
            control: step && <UpdateStepButtons step={step} onAction={() => {}} />,
          }}
        />
      </div>
    </>
  );
}

function versionLayout() {
  const box = (element: Element | null | undefined) => {
    if (!element) throw new Error("The Version row did not draw");
    return element.getBoundingClientRect();
  };
  const version = document.querySelector('[data-setting="version"]');
  const byText = (text: string) =>
    [...(version?.querySelectorAll("div") ?? [])].find(
      (element) => element.childElementCount === 0 && element.textContent === text,
    );
  return {
    model: box(document.querySelector('[data-setting="model"]')),
    version: box(version),
    title: box(byText(m.settingsVersionTitle())),
    description: box(byText(m.settingsVersionNoNotes({ name: "Stable 0.1.30" }))),
    buttons: [...(version?.querySelectorAll("[data-update-buttons] button") ?? [])].map(box),
    labels: [...(version?.querySelectorAll("[data-update-buttons] button") ?? [])].map(
      (button) => button.textContent,
    ),
  };
}

test("at a phone's width Version's update buttons wrap under its title and its card keeps to the column", async () => {
  await page.viewport(402, 874);
  await draw(362, generalEnd());
  const { model, version, title, description, buttons } = versionLayout();
  expect(buttons).toHaveLength(2);
  expect(version.right).toBe(model.right);
  for (const button of buttons) {
    expect(button.left).toBeGreaterThanOrEqual(version.left);
    expect(button.right).toBeLessThanOrEqual(version.right);
    expect(button.top).toBeGreaterThanOrEqual(title.bottom);
    expect(button.bottom).toBeLessThanOrEqual(description.top);
  }
});

test("at a narrow phone's width Version's Check for updates and Update and restart wrap and its card keeps to the column", async () => {
  await page.viewport(360, 780);
  await draw(320, generalEnd(INSTALLS));
  const { model, version, buttons, labels } = versionLayout();
  expect(labels).toEqual(["Check for updates", "Update and restart"]);
  expect(version.right).toBe(model.right);
  for (const button of buttons) {
    expect(button.left).toBeGreaterThanOrEqual(version.left);
    expect(button.right).toBeLessThanOrEqual(version.right);
  }
});

test("at a phone's width Version's lone Check for updates stays on its title's line, clear of the description", async () => {
  await page.viewport(402, 874);
  await draw(362, generalEnd(CURRENT));
  const { title, description, buttons, labels } = versionLayout();
  expect(labels).toEqual(["Check for updates"]);
  for (const button of buttons) {
    expect(button.top).toBeLessThan(title.bottom);
    expect(button.bottom).toBeLessThanOrEqual(description.top);
  }
});

test("at a phone's width with no update control yet Version's description sits right under its title", async () => {
  await page.viewport(402, 874);
  await draw(362, generalEnd(null));
  const { title, description, buttons } = versionLayout();
  expect(buttons).toHaveLength(0);
  expect(description.top).toBe(title.bottom);
});

test("at a Mac window's width Version's update buttons stay on its title's line", async () => {
  await page.viewport(960, 640);
  await draw(900, generalEnd());
  const { model, version, title, description, buttons } = versionLayout();
  expect(version.right).toBe(model.right);
  for (const button of buttons) {
    expect(
      Math.abs((button.top + button.bottom) / 2 - (title.top + title.bottom) / 2),
    ).toBeLessThan(1);
  }
  // The buttons overhang the title's line, so the description sits right under the title.
  expect(description.top).toBe(title.bottom);
});
