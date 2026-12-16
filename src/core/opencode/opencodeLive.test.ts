import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { codingSpec } from "../../../tests/helpers/codingSession";
import { resolveOpencodeExecutable } from "./opencodeExecutable";
import { createOpenCodeSessionFactory } from "./session";

/**
 * Intent: the approved OpenCode plan's opt-in live check. Skipped unless
 * INFINITARY_OPENCODE_LIVE=1 and an OpenCode 2.5.1+ program is installed.
 * One short prompt, signed out, in a scratch folder. The careful check on
 * the task card is separate and does not run here.
 */
const LIVE = process.env.INFINITARY_OPENCODE_LIVE === "1";
const program = resolveOpencodeExecutable(process.env);

it.skipIf(!LIVE || !program)(
  "asks Hy4 flash Free to reply with the word ready",
  async () => {
    const home = mkdtempSync(join(tmpdir(), "infinitary-opencode-live-"));
    const factory = createOpenCodeSessionFactory({ clientVersion: "live-test" });
    const session = await factory.open(
      codingSpec({
        binding: { backend: "opencode", accountId: "live" },
        cwd: home,
        model: { provider: "opencode-free-models", id: "hy4-flash-free" },
        thinking: "low",
        instructions: "Reply with the word ready and nothing else.",
        recordDir: join(home, "record"),
      }),
    );
    const texts: string[] = [];
    session.subscribe((event) => {
      if (event.type === "assistant_delta") texts.push(event.text);
    });
    try {
      await session.prompt("Reply with the word ready");
    } finally {
      session.dispose();
      await session.closed();
    }
    expect(texts.join("").toLowerCase()).toContain("ready");
    // A real free model can take well past the runner's five-second default.
  },
  180_000,
);
