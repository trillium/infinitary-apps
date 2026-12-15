import { afterEach, describe, expect, it } from "vitest";
import { COMMAND_IDS, KEYBOARD_COMMANDS } from "../../shared/keyboard";
import { type CaptainConnection, captainAxi } from "./captainCommands";
import { runTaskAxiCli } from "./cli";

/**
 * `infinitary-axi window`, the captain's way to move the window by name
 * (the approved plan for moving the app by voice): `run <id>` answers "ran"
 * or the window's words for why not, and `commands` lists what it takes.
 */
const originalExitCode = process.exitCode;
afterEach(() => {
  process.exitCode = originalExitCode;
});

function connection(answers: Record<string, unknown>) {
  const asked: { channel: string; args: unknown[] }[] = [];
  const open = {
    call: async (_command: string, _op: string, input: { channel: string; args: unknown[] }) => {
      asked.push(input);
      return { kind: "answer", answer: { data: { value: answers[input.channel] } } };
    },
  } as unknown as CaptainConnection;
  return { open, asked };
}

async function run(open: CaptainConnection, argv: string[]) {
  process.exitCode = 0;
  let text = "";
  await runTaskAxiCli(await captainAxi("0.0.0", async () => open), argv, {
    write: (chunk) => {
      text += chunk;
    },
  });
  return { text, exitCode: process.exitCode };
}

describe("infinitary-axi window", () => {
  it("run asks the window's own request with the id and answers ran", async () => {
    const { open, asked } = connection({ "inf:window:run": { ran: true, message: "ran" } });
    const out = await run(open, ["window", "run", "settings.open"]);
    expect(out.exitCode).toBe(0);
    expect(out.text).toContain("result: ran");
    expect(asked).toEqual([{ channel: "inf:window:run", args: ["settings.open"] }]);
  });

  it("run --front asks for the window to come to the front, and without it asks no such thing", async () => {
    const { open, asked } = connection({ "inf:window:run": { ran: true, message: "ran" } });
    const out = await run(open, ["window", "run", "settings.open", "--front"]);
    expect(out.exitCode).toBe(0);
    expect(asked).toEqual([{ channel: "inf:window:run", args: ["settings.open", true] }]);
  });

  it("commands refuses --front, which only run takes, and asks nothing", async () => {
    const { open, asked } = connection({});
    const out = await run(open, ["window", "commands", "--front"]);
    expect(out.exitCode).toBe(2);
    expect(asked).toEqual([]);
  });

  it("run says the refusal's own words and exits 1 when the window did not run it", async () => {
    const words = "No card is open to press.";
    const { open } = connection({ "inf:window:run": { ran: false, message: words } });
    const out = await run(open, ["window", "run", "cards.choice-1"]);
    expect(out.exitCode).toBe(1);
    expect(out.text).toContain(words);
  });

  it("run without an id is malformed and sends nothing", async () => {
    const { open, asked } = connection({});
    const out = await run(open, ["window", "run"]);
    expect(out.exitCode).toBe(2);
    expect(asked).toEqual([]);
  });

  it("commands lists each command with its panel and whether it can run now", async () => {
    const { open } = connection({
      "inf:window:commands": {
        commands: [
          { id: "settings.open", label: "Open Settings" },
          { id: "panel:tasks:next", label: "Next task", panel: "Tasks", refusal: "No tasks yet." },
        ],
      },
    });
    const out = await run(open, ["window", "commands", "--json"]);
    expect(out.exitCode).toBe(0);
    expect(JSON.parse(out.text).commands).toEqual([
      { id: "settings.open", label: "Open Settings", panel: "", keys: "", takes: "", now: "ready" },
      {
        id: "panel:tasks:next",
        label: "Next task",
        panel: "Tasks",
        keys: "",
        takes: "",
        now: "No tasks yet.",
      },
    ]);
  });

  it("commands lists the keys and what a go-to command takes, for the screen --on names", async () => {
    const { open, asked } = connection({
      "inf:window:commands": {
        commands: [
          { id: "cards.go-to", label: "Go to a card", keys: ["⌘G"], takes: "card" },
          { id: "cards.done", label: "Done", keys: ["⌘D"] },
        ],
      },
    });
    const out = await run(open, ["window", "commands", "--on", "iphone", "--json"]);
    expect(out.exitCode).toBe(0);
    expect(asked).toEqual([{ channel: "inf:window:commands", args: ["iphone"] }]);
    expect(JSON.parse(out.text).commands).toMatchObject([
      { id: "cards.go-to", keys: "⌘G", takes: "card" },
      { id: "cards.done", keys: "⌘D", takes: "" },
    ]);
  });

  it("run --on and --target send the screen and the place, and only when named", async () => {
    const { open, asked } = connection({ "inf:window:run": { ran: true, message: "ran" } });
    const out = await run(open, [
      "window",
      "run",
      "cards.go-to",
      "--target",
      "card-1",
      "--on",
      "browser",
    ]);
    expect(out.exitCode).toBe(0);
    expect(asked).toEqual([
      { channel: "inf:window:run", args: ["cards.go-to", false, "browser", "card-1"] },
    ]);
    const onlyOn = await run(open, ["window", "run", "cards.next", "--on", "iphone"]);
    expect(onlyOn.exitCode).toBe(0);
    expect(asked[1]).toEqual({ channel: "inf:window:run", args: ["cards.next", false, "iphone"] });
  });

  it("run exits 2 for an id, target or screen no screen has, and 1 for a screen that is not open", async () => {
    const unknown = connection({
      "inf:window:run": { ran: false, why: "unknown", message: "No card is named card-9." },
    });
    const wrong = await run(unknown.open, ["window", "run", "cards.go-to", "--target", "card-9"]);
    expect(wrong.exitCode).toBe(2);
    expect(wrong.text).toContain("No card is named card-9.");
    const closed = connection({
      "inf:window:run": { ran: false, why: "closed", message: "Infinitary is not open on iphone." },
    });
    const shut = await run(closed.open, ["window", "run", "cards.next", "--on", "iphone"]);
    expect(shut.exitCode).toBe(1);
    expect(shut.text).toContain("Infinitary is not open on iphone.");
  });

  it("commands exits 2 for a screen no screen has, with the core's words", async () => {
    const { open } = connection({
      "inf:window:commands": {
        commands: [],
        unknownScreen:
          "toaster is not a screen: use here, a computer's name, iphone, phone:<name> or browser.",
      },
    });
    const out = await run(open, ["window", "commands", "--on", "toaster"]);
    expect(out.exitCode).toBe(2);
    expect(out.text).toContain("toaster is not a screen");
  });

  it("commands refuses --target, which only run takes", async () => {
    const { open, asked } = connection({});
    const out = await run(open, ["window", "commands", "--target", "x"]);
    expect(out.exitCode).toBe(2);
    expect(asked).toEqual([]);
  });

  // A program looks a command up in this list; a cut at 50 rows hid Show Cards from it.
  it("commands prints every command the window answers, and fewer only when --limit asks", async () => {
    const commands = COMMAND_IDS.map((id) => ({ id, label: KEYBOARD_COMMANDS[id].label }));
    const { open } = connection({ "inf:window:commands": { commands } });
    const ids = async (...flags: string[]) => {
      const out = await run(open, ["window", "commands", "--json", ...flags]);
      return (JSON.parse(out.text).commands as { id: string }[]).map((row) => row.id);
    };

    expect(await ids()).toEqual(commands.map((row) => row.id));
    expect(await ids("--limit", "3")).toEqual(commands.slice(0, 3).map((row) => row.id));
  });
});
