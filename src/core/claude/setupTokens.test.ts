import { describe, expect, it } from "vitest";
import { accountSessionToken, SetupTokenMissing } from "./setupTokens";

/**
 * The captain's words (FORK-11): the order is token command, then token file,
 * then browser sign-in. A file token is handed on descriptor 3, never the
 * environment. A program that is set and answers nothing does not fall through.
 */

const TOKEN = "sk-ant-oat01-file-token";

describe("which token a session uses", () => {
  it("uses a run's program or pool and does not fall through when it answers nothing", async () => {
    const program = await accountSessionToken({
      accountId: "acct_a",
      route: "program",
      readRunToken: async () => "from-program",
      commandSet: async () => true,
      fileToken: async () => TOKEN,
    });
    expect(program).toBe("from-program");
    const empty = await accountSessionToken({
      accountId: "acct_a",
      route: "pool",
      readRunToken: async () => undefined,
      commandSet: async () => false,
      fileToken: async () => TOKEN,
    });
    expect(empty).toBeUndefined();
  });

  it("uses the file when no command is set, and none when a token command is set", async () => {
    const file = await accountSessionToken({
      accountId: "acct_a",
      route: "folder",
      readRunToken: async () => "should-not-run",
      commandSet: async () => false,
      fileToken: async () => TOKEN,
    });
    expect(file).toEqual({ token: TOKEN, handoff: "descriptor" });
    const command = await accountSessionToken({
      accountId: "acct_a",
      route: "none",
      readRunToken: async () => undefined,
      commandSet: async () => true,
      fileToken: async () => TOKEN,
    });
    expect(command).toBeUndefined();
  });

  it("refuses a missing file instead of signing in", async () => {
    await expect(
      accountSessionToken({
        accountId: "acct_a",
        route: "none",
        readRunToken: async () => undefined,
        commandSet: async () => false,
        fileToken: async () => {
          throw new SetupTokenMissing();
        },
      }),
    ).rejects.toBeInstanceOf(SetupTokenMissing);
  });
});
