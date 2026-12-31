import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { simulateReducedMotion } from "../character/reducedMotion";
import { scrollTo } from "./fork_screenPlace";

// Source: FORK-1806 part screen-moves, the captain's ask for "the ability to smooth scroll to a
// point": a smooth scroll the person's Reduce Motion cuts and their own wheel or key stops.

type Stand = HTMLElement & { calls: ScrollToOptions[] };

/** A scroller that, asked to scroll smoothly, moves 100px every 40ms toward the target. */
function scroller(): Stand {
  let timer: ReturnType<typeof setInterval> | undefined;
  const el = {
    scrollTop: 0,
    calls: [] as ScrollToOptions[],
    scrollTo(options: ScrollToOptions) {
      el.calls.push(options);
      clearInterval(timer);
      const target = options.top ?? 0;
      if (options.behavior !== "smooth") {
        el.scrollTop = target;
        return;
      }
      timer = setInterval(() => {
        el.scrollTop = Math.min(target, el.scrollTop + 100);
        if (el.scrollTop >= target) clearInterval(timer);
      }, 40);
    },
  };
  return el as unknown as Stand;
}

const press = (name: string, trusted: boolean) => {
  const event = new Event(name);
  Object.defineProperty(event, "isTrusted", { value: trusted });
  document.dispatchEvent(event);
};

beforeEach(() => {
  vi.useFakeTimers();
  simulateReducedMotion(false);
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal("requestAnimationFrame", (draw: (at: number) => void) => {
    draw(0);
    return 0;
  });
});

afterEach(() => {
  simulateReducedMotion(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("scrolling a card to a point", () => {
  it("is smooth, and ends where it was sent", async () => {
    const el = scroller();
    const done = scrollTo(el, 1000, false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await done).toEqual({ stopped: false });
    expect(el.scrollTop).toBe(1000);
    expect(el.calls[0]).toEqual({ top: 1000, behavior: "smooth" });
  });

  it("is cut to the point at once by the person's Reduce Motion", async () => {
    simulateReducedMotion(true);
    const el = scroller();
    expect(await scrollTo(el, 1000, false)).toEqual({ stopped: false });
    expect(el.scrollTop).toBe(1000);
    expect(el.calls).toEqual([]);
  });

  it("is stopped where it is by the person's own key", async () => {
    const el = scroller();
    const done = scrollTo(el, 1000, false);
    await vi.advanceTimersByTimeAsync(130);
    press("keydown", true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await done).toEqual({ stopped: true });
    expect(el.scrollTop).toBeLessThan(1000);
    expect(el.calls.at(-1)).toMatchObject({ behavior: "auto" });
  });

  it("is stopped by the person's wheel, and not by a program's synthetic key", async () => {
    const synthetic = scroller();
    const done = scrollTo(synthetic, 1000, false);
    await vi.advanceTimersByTimeAsync(130);
    press("keydown", false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await done).toEqual({ stopped: false });
    expect(synthetic.scrollTop).toBe(1000);

    const wheeled = scroller();
    const second = scrollTo(wheeled, 1000, false);
    await vi.advanceTimersByTimeAsync(130);
    press("wheel", true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await second).toEqual({ stopped: true });
    expect(wheeled.scrollTop).toBeLessThan(1000);
  });
});
