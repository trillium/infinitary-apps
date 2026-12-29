import type { Options, SpawnedProcess } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { IdleClaudeQueryTimeout, withIdleClaudeQuery } from "./claudeIdleQuery";

/**
 * The token-login read (FORK-65) starts the client with no prompt through
 * this session: it must hand the client its own spawn, and a client that
 * never answers must not hold the caller past the time limit.
 */
function standIn() {
  const seen: { options?: Options; closed: boolean } = { closed: false };
  const factory = (params: { options: Options }) => {
    seen.options = params.options;
    return {
      close: () => {
        seen.closed = true;
      },
    };
  };
  return { seen, factory };
}

describe("an idle client session", () => {
  it("starts the client with the spawn its caller gives, which carries a token on a descriptor", async () => {
    const { seen, factory } = standIn();
    const spawn = (() => ({}) as SpawnedProcess) as NonNullable<Options["spawnClaudeCodeProcess"]>;
    await withIdleClaudeQuery(
      { factory, timeoutMs: 1000, timeoutText: "late", spawn },
      async () => 1,
    );
    expect(seen.options?.spawnClaudeCodeProcess).toBe(spawn);
    expect(seen.closed).toBe(true);
  });

  it("gives up at the time limit and closes the client when it never answers", async () => {
    const { seen, factory } = standIn();
    await expect(
      withIdleClaudeQuery(
        { factory, timeoutMs: 20, timeoutText: "late" },
        () => new Promise<never>(() => {}),
      ),
    ).rejects.toBeInstanceOf(IdleClaudeQueryTimeout);
    expect(seen.closed).toBe(true);
  });
});
