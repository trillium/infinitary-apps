import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOG_HOST_LINE_MAX, LOG_HOST_TAIL_BYTES } from "@shared/logLinks";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readHostLog } from "./hostLog";

// FORK-732, the captain's ask to read the host log on a page: the end of the run's file,
// each line cut and redacted, timing lines hidden unless asked.
const WHOLE = "ab ".repeat(660);

describe("readHostLog", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "host-log-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const file = () => join(dir, "run.log");

  it("cuts a line at 2,000 characters", async () => {
    writeFileSync(file(), `${"ab ".repeat(1000)}\nshort\n`);
    const { lines } = await readHostLog({ file: file() });
    expect(lines).toEqual(["ab ".repeat(1000).slice(0, LOG_HOST_LINE_MAX), "short"]);
  });

  it("reads at most the last 2 MiB and drops the line it started inside", async () => {
    // Long lines, so the 2 MiB tail holds fewer lines than a read may ask for and its first line is the cut one.
    const line = `${WHOLE}\n`;
    const before = "FIRST-LINE-OUTSIDE-THE-TAIL\n";
    writeFileSync(
      file(),
      before + line.repeat(Math.ceil(LOG_HOST_TAIL_BYTES / 1981) + 10) + "LAST\n",
    );
    const answer = await readHostLog({ file: file(), lines: 5000 });
    expect(answer.truncated).toBe(true);
    expect(answer.lines.at(-1)).toBe("LAST");
    expect(answer.lines).not.toContain("FIRST-LINE-OUTSIDE-THE-TAIL");
    // Every kept line is whole: a part line from the cut is never shown.
    expect(answer.lines.slice(0, -1).every((one) => one === WHOLE)).toBe(true);
  });

  it("answers the newest lines asked for, hides timing lines unless asked, and redacts", async () => {
    writeFileSync(
      file(),
      [
        "[crew] one",
        "[ticker] 5ms",
        "curl -H 'Authorization: Bearer abcdefghij1234567890' https://api.example.test/user",
        "[crew] three",
      ].join("\n"),
    );
    expect((await readHostLog({ file: file(), lines: 2 })).lines).toEqual([
      "curl -H [redacted credential]",
      "[crew] three",
    ]);
    // Three lines reach back past the timing line, so a default read must leave it out.
    expect((await readHostLog({ file: file(), lines: 3 })).lines).toEqual([
      "[crew] one",
      "curl -H [redacted credential]",
      "[crew] three",
    ]);
    expect((await readHostLog({ file: file(), timing: true })).lines).toContain("[ticker] 5ms");
  });

  it("says why there is nothing to read, as a typed fact", async () => {
    expect(await readHostLog({ file: null })).toMatchObject({ lines: [], note: "no-file" });
    expect(await readHostLog({ file: join(dir, "missing.log") })).toMatchObject({
      lines: [],
      note: "unreadable",
    });
    writeFileSync(file(), "one\n");
    expect((await readHostLog({ file: file() })).note).toBeNull();
  });
});
