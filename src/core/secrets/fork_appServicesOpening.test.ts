import { afterEach, describe, expect, it, vi } from "vitest";
import { disposableCustody } from "../../../tests/helpers/disposableCustody";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { secretsSignInValues } from "../forge/signInValues";
import type { SecretCustody } from "./custody";
import { ProtectedSecrets } from "./protected";
import { SecretsSettings } from "./settings";
import { STORAGE_OPENING_MS } from "./storageState";

// Intent: SCR-3361 (the fork's error log sweep, Dec 28): while an Unlock
// prompt on the first mate's Mac waited unanswered, Secrets never finished
// opening, and every GitHub read, git push through the app and crew change
// tool waited on the sign-in kept in Secrets for two hours, though a crew
// command already answers `opening` after 20 s. An app service's use answers
// unavailable once the opening has run 20 s, and still waits for an opening
// that finishes sooner. The controller, store and sign-in broker are real;
// custody is the disposable stand-in, held while the prompt is up, as the
// Keychain's one turn holds every call behind its dialog.
const TOKEN = "gho_invented_scr3361_kept";

afterEach(() => {
  vi.useRealTimers();
});

/** A home whose GitHub sign-in an earlier start kept in Secrets, started again behind a prompt. */
async function homeBehindPrompt() {
  const custody = disposableCustody();
  const dir = scratchDir("fork-app-services-opening-");
  let release: (() => void) | undefined;
  let prompt: Promise<void> | undefined;
  const held: SecretCustody = {
    read: async (slot) => {
      while (prompt) await prompt;
      return custody.read(slot);
    },
    write: async (slot, bytes) => {
      while (prompt) await prompt;
      return custody.write(slot, bytes);
    },
  };
  const start = (over: SecretCustody) =>
    new SecretsSettings({
      open: (initialize) =>
        ProtectedSecrets.open({
          dir,
          custody: over,
          initialize,
          environment: () => ({}),
          authentication: { available: async () => true, confirm: async () => true },
        }),
      raise: () => {},
      withdraw: () => {},
      changed: () => {},
    });
  const earlier = start(custody);
  const ref = await earlier.keepHidden({
    label: "GitHub sign-in: octo",
    value: Buffer.from(TOKEN, "utf8"),
  });
  if (!ref) throw new Error("The earlier start kept no sign-in.");
  const values = secretsSignInValues(start(held));
  return {
    read: () =>
      values.use({
        host: "github.com",
        name: "GitHub",
        kept: { secret: ref },
        use: "read",
        work: async (value) => value,
      }),
    showPrompt: () => {
      prompt = new Promise((resolve) => {
        release = () => {
          prompt = undefined;
          resolve();
        };
      });
    },
    answerPrompt: () => release?.(),
  };
}

describe("an app service's use while Secrets is still opening", () => {
  it("answers unavailable 20 s after the opening began, behind a prompt nobody answers", async () => {
    const home = await homeBehindPrompt();
    vi.useFakeTimers();
    home.showPrompt();
    const answers: unknown[] = [];
    void home.read().then((answer) => answers.push(answer));
    await vi.advanceTimersByTimeAsync(STORAGE_OPENING_MS - 1);
    expect(answers).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(answers).toEqual([{ problem: "unavailable" }]);
    // The bound runs from the opening's start: a read asked later answers at once.
    void home.read().then((answer) => answers.push(answer));
    await vi.advanceTimersByTimeAsync(0);
    expect(answers).toEqual([{ problem: "unavailable" }, { problem: "unavailable" }]);
    home.answerPrompt();
  });

  it("waits for an opening that finishes within 20 s and reads the kept value", async () => {
    const home = await homeBehindPrompt();
    vi.useFakeTimers();
    home.showPrompt();
    const answers: unknown[] = [];
    const read = home.read().then((answer) => answers.push(answer));
    await vi.advanceTimersByTimeAsync(STORAGE_OPENING_MS / 2);
    expect(answers).toEqual([]);
    home.answerPrompt();
    vi.useRealTimers();
    await read;
    expect(answers).toEqual([{ value: TOKEN }]);
  });
});
