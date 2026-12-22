import { describe, expect, it } from "vitest";
import {
  accountSessionToken,
  DESCRIPTOR_CLIENT_FLOOR,
  SetupTokenClientTooOld,
  SetupTokenMissing,
} from "./setupTokens";

/**
 * The captain's words (FORK-11): the order is token command, then token file,
 * then browser sign-in. A file token is handed on descriptor 3, never the
 * environment. A program that is set and answers nothing does not fall through.
 * A file token is refused unless the client is Claude Code 2.1.337 or newer,
 * the version confirmed to read descriptor 3.
 */

const TOKEN = "sk-ant-oat01-file-token";
const ready = async () => DESCRIPTOR_CLIENT_FLOOR;

describe("which token a session uses", () => {
  it("uses a run's program or pool and does not fall through when it answers nothing", async () => {
    const program = await accountSessionToken({
      accountId: "acct_a",
      route: "program",
      readRunToken: async () => "from-program",
      commandSet: async () => true,
      fileToken: async () => TOKEN,
      clientVersion: ready,
      platform: "darwin",
    });
    expect(program).toEqual({ token: "from-program" });
    const empty = await accountSessionToken({
      accountId: "acct_a",
      route: "pool",
      readRunToken: async () => undefined,
      commandSet: async () => false,
      fileToken: async () => TOKEN,
      clientVersion: ready,
      platform: "darwin",
    });
    expect(empty).toBeUndefined();
  });

  it("refuses a token on Windows, where the client never received it on descriptor 3", async () => {
    await expect(
      accountSessionToken({
        accountId: "acct_a",
        route: "pool",
        readRunToken: async () => "from-run",
        commandSet: async () => false,
        fileToken: async () => undefined,
        clientVersion: ready,
        platform: "win32",
      }),
    ).rejects.toThrow(/not used with Claude Code on Windows/);
  });

  it("refuses a program or pool token to a client that cannot read descriptor 3", async () => {
    for (const route of ["program", "pool"] as const) {
      await expect(
        accountSessionToken({
          accountId: "acct_a",
          route,
          readRunToken: async () => "from-run",
          commandSet: async () => false,
          fileToken: async () => undefined,
          clientVersion: async () => "2.1.336",
        }),
      ).rejects.toBeInstanceOf(SetupTokenClientTooOld);
    }
  });

  it("uses the file when no command is set, and none when a token command is set", async () => {
    const file = await accountSessionToken({
      accountId: "acct_a",
      route: "none",
      readRunToken: async () => "should-not-run",
      commandSet: async () => false,
      fileToken: async () => TOKEN,
      clientVersion: ready,
      platform: "darwin",
    });
    expect(file).toEqual({ token: TOKEN });
    const command = await accountSessionToken({
      accountId: "acct_a",
      route: "none",
      readRunToken: async () => undefined,
      commandSet: async () => true,
      fileToken: async () => TOKEN,
      clientVersion: async () => "2.1.336",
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
        clientVersion: ready,
        platform: "darwin",
      }),
    ).rejects.toBeInstanceOf(SetupTokenMissing);
  });

  it("refuses a file token when the client is older than 2.1.337 or did not say", async () => {
    await expect(
      accountSessionToken({
        accountId: "acct_a",
        route: "none",
        readRunToken: async () => undefined,
        commandSet: async () => false,
        fileToken: async () => TOKEN,
        clientVersion: async () => "2.1.336",
      }),
    ).rejects.toBeInstanceOf(SetupTokenClientTooOld);
    await expect(
      accountSessionToken({
        accountId: "acct_a",
        route: "none",
        readRunToken: async () => undefined,
        commandSet: async () => false,
        fileToken: async () => TOKEN,
        clientVersion: async () => undefined,
      }),
    ).rejects.toBeInstanceOf(SetupTokenClientTooOld);
  });
});
