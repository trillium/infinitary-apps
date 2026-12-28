import { describe, expect, it } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import { UsageStore } from "../storage/usageStore";
import { readUsageNow } from "../usage/usageNow";
import { type CaptainConnection, captainAxi } from "./captainCommands";
import { answerTaskAxiCommand } from "./cli";

// FORK-1812: `infinitary-axi usage --json` prints the read as the core answers it,
// so a script, the MCP tool and the command agree.
const NOW = Date.UTC(2026, 11, 27, 1, 44, 29);

function seededRead() {
  const db = freshDatabase();
  const store = new UsageStore(db);
  store.record({
    taskId: "firstmate",
    accountId: "acct_0606bcafc834",
    model: { provider: "anthropic", id: "claude-opus-5-5" },
    usage: { input: 10, output: 5 },
    at: NOW - 4 * 60_000,
  });
  return readUsageNow({
    db,
    now: NOW,
    counts: { working: 4, idle: 489, queued: 571 },
    working: [],
    known: [{ id: "acct_0606bcafc834", provider: "claude", name: "acct_0606bcafc834" }],
    computerName: () => "ultra",
  });
}

function connectionAnswering(read: unknown, asked: string[]): CaptainConnection {
  return {
    call: async (_command, _op, input) => {
      const channel = (input as { channel: string }).channel;
      asked.push(channel);
      return {
        kind: "answer",
        answer: { data: { value: channel === "inf:usage:now" ? read : [] } },
      };
    },
  } as CaptainConnection;
}

describe("infinitary-axi usage", () => {
  it("prints the read whole with --json", async () => {
    const read = seededRead();
    const asked: string[] = [];
    const tool = captainAxi("0.0.0", async () => connectionAnswering(read, asked));
    const answer = await answerTaskAxiCommand(tool, ["usage", "--json"]);
    expect(JSON.parse(answer?.stdout ?? "{}")).toEqual(read);
    expect(asked).toEqual(["inf:usage:now"]);
  });

  it("prints the crew and the account's last call in the terminal's own encoding by default", async () => {
    const tool = captainAxi("0.0.0", async () => connectionAnswering(seededRead(), []));
    const answer = await answerTaskAxiCommand(tool, ["usage"]);
    expect(answer?.stdout).toContain("working: 4");
    expect(answer?.stdout).toContain("claude-opus-5-5");
    expect(answer?.stdout).toContain("acct_0606bcafc834");
  });

  it("takes no words", async () => {
    const tool = captainAxi("0.0.0", async () => connectionAnswering(seededRead(), []));
    const answer = await answerTaskAxiCommand(tool, ["usage", "now"]);
    expect(answer?.exitCode).toBe(2);
  });
});
