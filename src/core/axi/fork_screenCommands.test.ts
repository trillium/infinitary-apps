import { MOVE_WORDS, SCREEN_MOVE_COMMANDS } from "@shared/fork_screenMoves";
import { afterEach, describe, expect, it } from "vitest";
import { type CaptainConnection, captainAxi } from "./captainCommands";
import { runTaskAxiCli } from "./cli";
import { pointFrom } from "./fork_screenCommands";

// Source: FORK-1806 part screen-moves: `screen scroll` takes a fraction, a heading, an anchor, top or end.
describe("a point as the terminal writes it", () => {
  it("reads top and end, an #anchor and a fraction from 0 to 1", () => {
    expect(pointFrom("top", undefined)).toEqual({ edge: "top" });
    expect(pointFrom("end", undefined)).toEqual({ edge: "end" });
    expect(pointFrom("#risk", undefined)).toEqual({ anchor: "risk" });
    expect(pointFrom("0.5", undefined)).toEqual({ fraction: 0.5 });
  });

  it("reads anything else as a heading's words, and --heading forces words that look like a number", () => {
    expect(pointFrom("What changed", undefined)).toEqual({ heading: "What changed" });
    expect(pointFrom("2", undefined)).toEqual({ heading: "2" });
    expect(pointFrom("", "0.5")).toEqual({ heading: "0.5" });
  });
});

// Intent (FORK-844, the captain's ask): "control the position of the card on the screen ... is it
// maximized? ... have a image maximized?", from the terminal as from a connected program.
describe("how a screen views its card, as the terminal writes it", () => {
  const originalExitCode = process.exitCode;
  afterEach(() => {
    process.exitCode = originalExitCode;
  });

  async function run(answers: Record<string, unknown>, argv: string[]) {
    const asked: { channel: string; args: unknown[] }[] = [];
    const open = {
      call: async (_command: string, _op: string, input: { channel: string; args: unknown[] }) => {
        asked.push(input);
        return { kind: "answer", answer: { data: { value: answers[input.channel] } } };
      },
    } as unknown as CaptainConnection;
    process.exitCode = 0;
    let text = "";
    await runTaskAxiCli(await captainAxi("0.0.0", async () => open), ["screen", ...argv], {
      write: (chunk) => {
        text += chunk;
      },
    });
    return { text, exitCode: process.exitCode, asked };
  }

  const opened = { maximized: true, open: { kind: "picture", number: 2, of: 3 } };
  const shown = {
    "inf:window:run": {
      ran: true,
      message: MOVE_WORDS.shown,
      value: {
        place: { top: 0, bottom: 0.3, at_end: false },
        front: { card: "card-1" },
        pinned: null,
        view: opened,
      },
    },
  };
  const show = (...flags: string[]) =>
    run(shown, ["show", "phone-1f0c", "--card", "card-1", "--json", ...flags]);

  it("asks a size and a picture with the card, and prints the view the screen answers", async () => {
    const out = await show("--maximize", "--picture", "2");
    expect(out.exitCode, out.text).toBe(0);
    expect(out.asked).toHaveLength(1);
    const [command, front, screen, target] = out.asked[0]?.args ?? [];
    expect([command, front, screen]).toEqual([SCREEN_MOVE_COMMANDS.show, false, "phone-1f0c"]);
    expect(JSON.parse(String(target))).toEqual({
      move: "show",
      by: "terminal",
      card: "card-1",
      maximized: true,
      picture: 2,
    });
    expect(JSON.parse(out.text).view).toEqual(opened);
  });

  it("asks it restored and the picture closed, and leaves out what no flag names", async () => {
    const closed = await show("--restore", "--close-picture");
    expect(JSON.parse(String(closed.asked[0]?.args[3]))).toMatchObject({
      maximized: false,
      picture: null,
    });
    const plain = JSON.parse(String((await show()).asked[0]?.args[3]));
    expect(plain).toEqual({ move: "show", by: "terminal", card: "card-1" });
  });

  it.each([
    ["both sizes", ["--card", "card-1", "--maximize", "--restore"]],
    ["a picture to open and to close", ["--card", "card-1", "--picture", "1", "--close-picture"]],
    ["a picture counted from 0", ["--card", "card-1", "--picture", "0"]],
    ["a size for a task's record", ["--task", "FORK-1", "--maximize"]],
  ])("refuses %s and asks no screen", async (_what, flags) => {
    const out = await run(shown, ["show", "phone-1f0c", ...flags]);
    expect(out.exitCode).toBe(2);
    expect(out.asked).toEqual([]);
  });

  it("lists each screen's size and what it has open", async () => {
    const row = { on: "mewtwo", kind: "phone", card: "card-1", visible: true, since: 1 };
    const out = await run(
      {
        "inf:screens:list": [
          { ...row, screen: "phone-1f0c", view: opened },
          { ...row, screen: "window-old" },
        ],
      },
      ["list", "--json"],
    );
    expect(JSON.parse(out.text).screens).toMatchObject([
      { screen: "phone-1f0c", maximized: true, open: "picture 2/3" },
      { screen: "window-old", maximized: "", open: "" },
    ]);
  });
});
