import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { SettingRow } from "../../src/renderer/src/settings/settingRows";

// Source: the captain's ask that phones be fine in the web view (FORK-30, part fit-phone-width): a
// Mobile Safari run at 402 px showed a row's words squeezed to a 20 px column beside a wide field.
async function draw(width: number, node: ReactNode) {
  // Both tests query the document, so the first one's row must be gone before the second draws.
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
