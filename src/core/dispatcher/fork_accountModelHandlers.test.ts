import { describe, expect, it, vi } from "vitest";
import { tellPanelsOfUseWhenSave } from "./fork_accountModelHandlers";

/**
 * PERS-74, part read-account-rules: a panel reading `claude.rules` hears a
 * Use when save, the one rule change that sent no push before.
 */
describe("tellPanelsOfUseWhenSave", () => {
  it("sends the push after a save and answers what the save answered", async () => {
    const emit = vi.fn();
    const order: string[] = [];
    const saved = { ok: true as const, label: "Account 1" };
    const handlers = tellPanelsOfUseWhenSave(
      {
        "inf:accounts:use-when": (_id: string) => {
          order.push("saved");
          return saved;
        },
      },
      (...args) => {
        order.push("told");
        emit(...args);
      },
    );
    expect(handlers["inf:accounts:use-when"]("acct")).toBe(saved);
    expect(order).toEqual(["saved", "told"]);
    expect(emit).toHaveBeenCalledWith("inf:models:changed", { ok: true });
  });

  it("sends nothing for a save that is refused, and waits for a save that takes time", async () => {
    const emit = vi.fn();
    const refused = tellPanelsOfUseWhenSave(
      {
        "inf:accounts:use-when": () => {
          throw new Error("No account");
        },
      },
      emit,
    );
    expect(() => refused["inf:accounts:use-when"]()).toThrow("No account");
    expect(emit).not.toHaveBeenCalled();
    let done = (_: { ok: true }) => {};
    const slow = tellPanelsOfUseWhenSave(
      { "inf:accounts:use-when": () => new Promise<{ ok: true }>((resolve) => (done = resolve)) },
      emit,
    );
    const pending = slow["inf:accounts:use-when"]();
    expect(emit).not.toHaveBeenCalled();
    done({ ok: true });
    await pending;
    expect(emit).toHaveBeenCalledTimes(1);
  });
});
