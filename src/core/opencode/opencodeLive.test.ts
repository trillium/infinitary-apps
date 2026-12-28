import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { codingSpec } from "../../../tests/helpers/codingSession";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { resolveOpencodeExecutable } from "./opencodeExecutable";
import { isAllowedOpenCodeModel } from "./opencodeModels";
import { createOpenCodeSessionFactory } from "./session";

/**
 * Intent: the approved OpenCode plan's opt-in live check. Skipped unless
 * INFINITARY_OPENCODE_LIVE=1 and an OpenCode 2.5.1+ program is installed.
 * One short prompt, signed out, in a scratch folder, to Hy4 flash Free or the
 * listed model INFINITARY_OPENCODE_LIVE_MODEL names (one model's free limit
 * can be spent while the others serve).
 */
const LIVE = process.env.INFINITARY_OPENCODE_LIVE === "1";
const program = resolveOpencodeExecutable(process.env);
const MODEL = process.env.INFINITARY_OPENCODE_LIVE_MODEL ?? "hy4-flash-free";

it.skipIf(!LIVE || !program)(
  `asks ${MODEL} to reply with the word ready`,
  async () => {
    expect(isAllowedOpenCodeModel(MODEL)).toBe(true);
    const home = scratchDir("infinitary-opencode-live-");
    // OpenCode unpacks libraries into the temp folder and leaves them there.
    vi.stubEnv("TMPDIR", home);
    const factory = createOpenCodeSessionFactory({ clientVersion: "live-test" });
    const session = await factory.open(
      codingSpec({
        binding: { backend: "opencode", accountId: "live" },
        cwd: home,
        model: { provider: "opencode-free-models", id: MODEL },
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
      vi.unstubAllEnvs();
    }
    expect(texts.join("").toLowerCase()).toContain("ready");
    // A real free model can take well past the runner's five-second default.
  },
  180_000,
);
