import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { KeyRefused, keyFromFile, keyFromText } from "./fork_keyFile";

/**
 * FORK-383, the captain's constraint: "read API keys from file path or stdin
 * only". A key is one line; what a file or a pipe adds after it is taken
 * off, and a refusal never repeats what was read.
 */
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fileHolding(text: string): string {
  const dir = mkdtempSync(join(tmpdir(), "infinitary-key-file-"));
  dirs.push(dir);
  const file = join(dir, "provider.key");
  writeFileSync(file, text, { mode: 0o600 });
  return file;
}

describe("a key read from a file or standard input", () => {
  it("is the file's one line, without the line ending an editor or echo adds", async () => {
    expect(await keyFromFile(fileHolding("sk-ant-api03-abc_DEF-123\n"))).toBe(
      "sk-ant-api03-abc_DEF-123",
    );
    expect(await keyFromFile(fileHolding("sk-ant-api03-abc_DEF-123\r\n"))).toBe(
      "sk-ant-api03-abc_DEF-123",
    );
    expect(keyFromText("sk-ant-api03-abc_DEF-123", "Standard input")).toBe(
      "sk-ant-api03-abc_DEF-123",
    );
  });

  it("reads a relative path from the folder the command ran in", async () => {
    const file = fileHolding("sk-or-v1-0123456789\n");
    expect(await keyFromFile("provider.key", join(file, ".."))).toBe("sk-or-v1-0123456789");
  });

  it("refuses a file of several lines without repeating any of them", async () => {
    const file = fileHolding("OPENROUTER_API_KEY=sk-or-v1-0123456789\nOTHER=value\n");
    const refusal = await keyFromFile(file).catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(KeyRefused);
    expect((refusal as Error).message).toBe(`${file} holds more than one line; a key is one line`);
  });

  it("refuses an empty input and a file that is not there", async () => {
    expect(() => keyFromText("\n", "Standard input")).toThrow("Standard input is empty");
    const missing = join(tmpdir(), "infinitary-no-such-folder", "provider.key");
    await expect(keyFromFile(missing)).rejects.toThrow(
      `The key's file could not be read: ${missing}`,
    );
  });
});
