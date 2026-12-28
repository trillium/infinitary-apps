import { describe, expect, it } from "vitest";
import { SECRETS_STORAGE_WORDS } from "../secrets/commandWords";
import { SecretUsesThere } from "./secretUses";
import { secretsCommand, type TaskAsks } from "./toolCallbacks";

// Intent: SCR-1533, FORK-441's piece "secrets-storage-states": a task on a
// computer that runs work lists the home's catalog, and an empty list from a
// locked or unreadable home must not read as nothing kept. It reads the
// home's `inf:work:secrets` state and words; a home built before the state
// sends none, so none is claimed. Stand-in: the home's answer, as the work
// route carries it.
function asks(answer: object): TaskAsks {
  return {
    task: "task-there",
    call: async () => answer,
    withDeadline: async (_channel, run) => run(new AbortController().signal),
    log: () => {},
  };
}

describe("a task on a computer that runs work reads where the home's storage stands", () => {
  it("carries the home's state and its own repair words, a lost key included", async () => {
    const command = secretsCommand(
      asks({ secrets: [], storage: "key-unreadable", storageHelp: SECRETS_STORAGE_WORDS.keyLost }),
    );
    expect(await command.storage?.()).toEqual({
      state: "key-unreadable",
      help: SECRETS_STORAGE_WORDS.keyLost,
    });
    expect(await command.list()).toEqual([]);
  });

  it("claims no state from a home built before it", async () => {
    expect(await secretsCommand(asks({ secrets: [] })).storage?.()).toBeUndefined();
  });

  it("reaches the command that checks and injects there, not only the catalog", async () => {
    const catalog = secretsCommand(asks({ secrets: [], storage: "locked" }));
    const uses = new SecretUsesThere({
      runsDir: "/nowhere",
      environment: () => ({}),
      home: {
        list: () => catalog.list(),
        storage: async () => catalog.storage?.(),
        use: async () => {
          throw new Error("not asked");
        },
        take: async () => {
          throw new Error("not asked");
        },
      },
    });
    expect(await uses.storage()).toEqual({ state: "locked", help: SECRETS_STORAGE_WORDS.locked });
  });
});
