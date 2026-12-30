import { describe, expect, it } from "vitest";
import { hiddenAccountWords } from "./fork_accountCommandWords";

/**
 * FORK-383, the captain's constraint: "Never put secrets on the command
 * line". The command refuses a key typed as a word, but the activity feed
 * records the line it was typed on, so the feed shows an `account` line whole
 * only when every word is one the command takes.
 */
describe("what the activity feed shows of an account line", () => {
  it("shows a line whole when every word is the command's own", () => {
    expect(
      hiddenAccountWords([
        "account",
        "add",
        "custom",
        "--name",
        "ollama",
        "--base-url",
        "http://ultra:11434/v1",
        "--model",
        "qwen3-coder:30b=65536/16384",
        "--key-file",
        "/Users/someone/keys/ollama.key",
        "--allow-http",
      ]),
    ).toBeUndefined();
    expect(hiddenAccountWords(["account", "list", "--json"])).toBeUndefined();
    expect(hiddenAccountWords(["account", "edit", "glimmer", "--budget=20/month"])).toBeUndefined();
  });

  it("hides the arguments of a line that holds a word the command does not take", () => {
    const hidden = "account add [arguments hidden]";
    // A key after a flag the command has none of, as its own word and joined by =.
    expect(hiddenAccountWords(["account", "add", "openrouter", "--key", "sk-or-v1-abc"])).toBe(
      hidden,
    );
    expect(hiddenAccountWords(["account", "add", "openrouter", "--key=sk-or-v1-abc"])).toBe(hidden);
    // A key as a bare word after the provider.
    expect(hiddenAccountWords(["account", "add", "openrouter", "sk-or-v1-abc"])).toBe(hidden);
    // A value joined to a switch, which takes none.
    expect(hiddenAccountWords(["account", "add", "custom", "--allow-http=sk-abc"])).toBe(hidden);
  });

  it("shows a line whose key came from standard input without the key", () => {
    expect(
      hiddenAccountWords([
        "account",
        "add",
        "custom",
        "--name",
        "glimmer",
        "--base-url",
        "https://glimmer.example/v1",
        "--key-stdin",
        "sk-glimmer-0123456789",
        "--model",
        "glimmer-1",
      ]),
    ).toBe(
      "account add custom --name glimmer --base-url https://glimmer.example/v1 --model glimmer-1 [key hidden]",
    );
    // Joined by =, the flag is not the launcher's: the whole line hides.
    expect(hiddenAccountWords(["account", "add", "openrouter", "--key-stdin=sk-or-v1-abc"])).toBe(
      "account add [arguments hidden]",
    );
  });

  it("always hides what answers a sign-in's step, which may be a pasted code", () => {
    expect(hiddenAccountWords(["account", "answer", "3f9a1c0b2d4e", "--value", "482-913"])).toBe(
      "account answer [arguments hidden]",
    );
    expect(
      hiddenAccountWords(["account", "answer", "3f9a1c0b2d4e", "--key-stdin", "482-913"]),
    ).toBe("account answer [arguments hidden]");
  });

  it("leaves every other command's line to its own rule", () => {
    expect(hiddenAccountWords(["card", "list"])).toBeUndefined();
    expect(hiddenAccountWords(["api", "inf:accounts:list"])).toBeUndefined();
  });
});
