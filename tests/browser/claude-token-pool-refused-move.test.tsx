import type { ClaudeTokenPoolView } from "@shared/claudeTokenPool";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { ClaudeTokenPoolRows } from "../../src/renderer/src/settings/ClaudeTokenPoolRows";
import * as m from "../../src/shared/i18n/messages.generated";

// SCR-120's token pool box, review INA-281 R2: a move the store refuses says why in the
// box's live line and in a visible alert line, and the arrow that asked for it does not pull
// focus on a later move. A refused pause shows the same alert line, and a change that goes through clears it,
// where a reload of the same pool does not.

const REFUSAL = "The pool could not be saved.";

const tokens: ClaudeTokenPoolView["tokens"] = [
  { account: "Work", kept: "protected", fingerprint: "3fa9c21b", paused: false },
  { account: "Home", kept: "protected", fingerprint: "a07d44e0", paused: false },
  { account: "Side", kept: "protected", fingerprint: "55e0c1d2", paused: false },
];

const viewOf = (order: string[]): ClaudeTokenPoolView => ({
  rule: "order",
  reservePercent: 10,
  source: "none",
  allowPlainHttp: false,
  tokens: order.flatMap((name) => tokens.filter((token) => token.account === name)),
  overridden: false,
  next: { account: order[0] ?? "Work", why: "first" },
  left: {},
});

test("a refused arrow move announces the refusal and leaves focus where the person put it", async () => {
  const mount = document.createElement("div");
  document.body.append(mount);
  const root = createRoot(mount);
  const said: string[] = [];
  const send = vi.fn(async () => REFUSAL);
  const draw = (order: string[], changes = 0) =>
    flushSync(() =>
      root.render(
        <>
          <ClaudeTokenPoolRows
            view={viewOf(order)}
            send={send}
            announce={(words) => said.push(words)}
            changes={changes}
          />
          <button type="button" data-elsewhere="" />
        </>,
      ),
    );
  try {
    draw(["Work", "Home", "Side"]);
    const arrow = (name: string, which: "up" | "down") =>
      mount.querySelector<HTMLElement>(`[data-pool-row="${name}"] [data-pool-${which}]`);
    arrow("Work", "down")?.click();
    await expect.poll(() => said).toEqual([REFUSAL]);
    const refusal = () => mount.querySelector("[data-pool-refusal]")?.textContent;
    await expect.poll(refusal).toBe(REFUSAL);

    // The pool's own reload hands the same pool in a new object; nothing went through, so the line stays.
    draw(["Work", "Home", "Side"]);
    expect(refusal()).toBe(REFUSAL);

    // A later change moves Work to the place the refused press asked for; focus is elsewhere.
    const elsewhere = mount.querySelector<HTMLElement>("[data-elsewhere]");
    elsewhere?.focus();
    draw(["Home", "Work", "Side"], 1);
    expect(refusal()).toBeUndefined();
    expect(document.activeElement).toBe(elsewhere);

    // A refused pause shows the same line.
    mount
      .querySelector<HTMLElement>(
        `[data-pool-row="Home"] [aria-label="${m.settingsClaudePoolTokenPauseLabel({ name: "Home" })}"]`,
      )
      ?.click();
    await expect.poll(refusal).toBe(REFUSAL);
  } finally {
    root.unmount();
    mount.remove();
  }
});
