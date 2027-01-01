import type { Card } from "@shared/cards";
import type { ScreenStep } from "@shared/fork_screenStep";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useShellStore } from "../app/store";
import { card, resetShell } from "../app/storeTestKit";
import { ScreenStepStrip } from "./fork_ScreenStepMark";

/**
 * Intent (the approved screen-steps plan and the captain's reply under it,
 * FORK-1511): a marked card's strip says why only the captain can, and links
 * the exact place: a page, a System Settings pane on a Mac's window, or the
 * command to copy; the task browser's own button opens the task browser.
 */

const MIC = "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone";
const step = (extra: Partial<ScreenStep>): ScreenStep => ({
  where: "MacBook",
  kind: "privacy-switch",
  whyOnlyYou: "macOS only takes your click",
  ...extra,
});
const strip = (screenStep: ScreenStep, extra: Partial<Card> = {}) =>
  renderToStaticMarkup(
    <ScreenStepStrip card={card({ id: "c", status: "ready", screenStep, ...extra })} />,
  );

beforeEach(resetShell);
afterEach(resetShell);

describe("a card's screen step strip", () => {
  it("names the place and why only the captain can, with a button to the System Settings pane", () => {
    const html = strip(step({ open: MIC }));
    expect(html).toContain("Screen step\u2003MacBook");
    expect(html).toContain("macOS only takes your click");
    expect(html).toContain("Open in System Settings");
    expect(html).not.toContain("data-screen-step-command");
  });

  it("opens a page with a button, and a command by showing it with Copy", () => {
    const page = strip(step({ where: "ultra", kind: "sign-in", open: "https://github.com/login" }));
    expect(page).toContain(">Open<");
    const command = strip(
      step({
        where: "ultra",
        kind: "terminal",
        open: "security find-generic-password -s heartbeat",
      }),
    );
    expect(command).toContain("security find-generic-password -s heartbeat");
    expect(command).toContain(">Copy<");
    expect(command).not.toContain(">Open<");
  });

  it("leaves the task browser's page to the card's own browser button", () => {
    const html = strip(
      step({ where: "task browser", kind: "sign-in", open: "https://github.com" }),
    );
    expect(html).toContain("Screen step\u2003task browser");
    expect(html).not.toContain(">Open<");
  });

  it("draws nothing for an unmarked card", () => {
    expect(
      renderToStaticMarkup(<ScreenStepStrip card={card({ id: "c", status: "ready" })} />),
    ).toBe("");
  });
});
