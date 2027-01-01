import { decodeMove, FIRSTMATE_BY, MOVE_WORDS } from "@shared/fork_screenMoves";
import type { WindowRunResult } from "@shared/windowRun";
import { describe, expect, it } from "vitest";
import { screenMoveChannels } from "./fork_screenMoveChannels";

// Source: FORK-1875 part first-mate-moves: the first mate's moves are the window
// runs a program's show and scroll make, named by the first mate and under the
// person's switch.
function channels(
  options: {
    on?: boolean;
    result?: WindowRunResult;
    results?: Record<string, WindowRunResult>;
  } = {},
) {
  const runs: { command: string; front: boolean; on: string; target: string }[] = [];
  const handlers = screenMoveChannels({
    run: async (command, front, on, target) => {
      runs.push({ command, front, on, target });
      return options.results?.[command] ?? options.result ?? { ran: true, message: "shown" };
    },
    on: () => options.on ?? true,
    keyOf: (task) => ({ "task-id-7": "FORK-1804", "FORK-1804": "FORK-1804" })[task],
  });
  return { runs, ...handlers };
}

describe("the first mate's screen moves", () => {
  it("shows a task's record on a screen as the first mate, naming the task by its key", async () => {
    const { runs, ...handlers } = channels();
    await handlers["inf:screens:show"]("page-ab12", {
      move: "show",
      task: "task-id-7",
      tab: "timeline",
      pin: true,
      at: { heading: "Risk" },
    });
    expect(runs[0]).toMatchObject({ command: "screen.show", front: false, on: "page-ab12" });
    expect(runs.map((run) => run.command)).toEqual(["screen.show", "screen.scroll"]);
    expect(decodeMove(runs[0]?.target)).toEqual({
      move: "show",
      by: FIRSTMATE_BY,
      task: "FORK-1804",
      tab: "timeline",
      pin: true,
    });
    expect(decodeMove(runs[1]?.target)).toEqual({
      move: "scroll",
      by: FIRSTMATE_BY,
      to: { heading: "Risk" },
    });
  });

  it("opens the record first and goes to the point as a second move, answering the show when the heading is missing", async () => {
    const { runs, ...handlers } = channels({
      results: {
        "screen.scroll": { ran: false, message: 'No heading reads "Nope".' },
      },
    });
    const answered = await handlers["inf:screens:show"]("a", {
      move: "show",
      task: "FORK-1804",
      pin: true,
      at: { heading: "Nope" },
      instant: true,
    });
    expect(runs.map((run) => run.command)).toEqual(["screen.show", "screen.scroll"]);
    expect(decodeMove(runs[0]?.target)).toEqual({
      move: "show",
      by: FIRSTMATE_BY,
      task: "FORK-1804",
      pin: true,
      instant: true,
    });
    expect(decodeMove(runs[1]?.target)).toEqual({
      move: "scroll",
      by: FIRSTMATE_BY,
      to: { heading: "Nope" },
      instant: true,
    });
    expect(answered).toEqual({
      ran: true,
      message: "shown",
      warnings: ['No heading reads "Nope".'],
    });
  });

  it("scrolls as the first mate", async () => {
    const { runs, ...handlers } = channels();
    await handlers["inf:screens:scroll"]("window-a", { move: "scroll", to: { fraction: 0.5 } });
    expect(decodeMove(runs[0]?.target)).toEqual({
      move: "scroll",
      by: FIRSTMATE_BY,
      to: { fraction: 0.5 },
    });
    expect(runs[0]?.command).toBe("screen.scroll");
  });

  it("refuses a show that names both a card and a task, neither, or a task no one has", async () => {
    const { runs, ...handlers } = channels();
    const show = handlers["inf:screens:show"];
    await expect(show("a", { move: "show", card: "c", task: "FORK-1804" })).rejects.toThrow(
      MOVE_WORDS.needsCardOrTask,
    );
    await expect(show("a", { move: "show" })).rejects.toThrow(MOVE_WORDS.needsCardOrTask);
    await expect(show("a", { move: "show", task: "NOPE-1" })).rejects.toThrow("No task NOPE-1");
    expect(runs).toEqual([]);
  });

  it("makes no run while the person's switch is off, and still reads the place", async () => {
    const { runs, ...handlers } = channels({ on: false });
    await expect(
      handlers["inf:screens:scroll"]("a", { move: "scroll", to: { edge: "end" } }),
    ).rejects.toThrow(MOVE_WORDS.off);
    expect(runs).toEqual([]);
    await handlers["inf:screens:place"]("a", true);
    expect(runs).toHaveLength(1);
    expect(decodeMove(runs[0]?.target)).toEqual({ move: "place", headings: true });
  });

  it("raises the screen's refusal in its own words", async () => {
    const { runs: _runs, ...handlers } = channels({
      result: { ran: false, why: "unknown", message: "No screen page-zz; screens lists them" },
    });
    await expect(
      handlers["inf:screens:scroll"]("page-zz", { move: "scroll", to: { edge: "top" } }),
    ).rejects.toThrow("No screen page-zz");
  });
});
