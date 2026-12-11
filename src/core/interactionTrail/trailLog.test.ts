import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TrailRecord } from "@shared/interactionTrail";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import {
  readTrail,
  TRAIL_LOG_MAX_BYTES,
  TrailLog,
  trailLogAside,
  withoutHomeFolder,
} from "./trailLog";

/**
 * Where the interaction trail is kept and what an export reads back (the
 * captain's build request, items 4 and 8: errors with their stacks, and the
 * last few minutes exported to attach to an issue).
 */

const ENV = {
  app: "0.8.17-fork.2",
  build: "14b8f85149feaaa3debcab95240767e51ea35364",
  os: "darwin 26.1 arm64",
  controlled: { app: "0.8.14", contract: "10.1.0", platform: "darwin" },
} as const;

function handler(at: number, action: string): TrailRecord {
  return {
    kind: "handler",
    id: "3f9a0c1e7b2d4a68",
    at,
    via: "call",
    action,
    side: "app",
    env: ENV,
  };
}

const actionOf = (record: TrailRecord) => (record.kind === "handler" ? record.action : record.kind);

function logIn(dir: string): string {
  return join(dir, "logs", "trail.jsonl");
}

describe("an interaction trail file", () => {
  it("reads back the records written at or after a moment, oldest first", () => {
    const path = logIn(scratchDir("trail-log-"));
    const log = new TrailLog(path);
    log.write(handler(1_000, "inf:cards:list"));
    log.write(handler(2_000, "inf:tasks:detail"));
    log.write(handler(3_000, "inf:cards:act"));
    expect(readTrail(path, 2_000).map(actionOf)).toEqual(["inf:tasks:detail", "inf:cards:act"]);
  });

  it("moves a full file aside and an export still reads both, the older first", () => {
    const path = logIn(scratchDir("trail-log-"));
    new TrailLog(path).write(handler(1_000, "inf:cards:list"));
    // A line no reader takes for a record, to fill the file to its limit.
    writeFileSync(path, `${"x".repeat(TRAIL_LOG_MAX_BYTES)}\n`, { flag: "a" });
    const log = new TrailLog(path);
    log.write(handler(2_000, "inf:tasks:detail"));
    log.write(handler(3_000, "inf:cards:act"));

    expect(readFileSync(trailLogAside(path), "utf8")).toContain("inf:tasks:detail");
    expect(readFileSync(path, "utf8")).not.toContain("inf:tasks:detail");
    expect(readTrail(path, 0).map(actionOf)).toEqual([
      "inf:cards:list",
      "inf:tasks:detail",
      "inf:cards:act",
    ]);
  });

  it("drops a record it cannot write rather than stopping the press", () => {
    const gone = join(scratchDir("trail-log-"), "no-such-data-folder", "logs", "trail.jsonl");
    expect(() => new TrailLog(gone).write(handler(1_000, "inf:cards:list"))).not.toThrow();
    expect(existsSync(gone)).toBe(false);
  });
});

describe("an export's records", () => {
  it("write the computer's home folder as ~ wherever an error names it", () => {
    const home = "/Users/riley";
    const error: TrailRecord = {
      kind: "error",
      id: "3f9a0c1e7b2d4a68",
      at: 1_000,
      message: "ENOENT: no such file, open '/Users/riley/Library/Application Support/infinitary/x'",
      stack: "Error: ENOENT\n    at open (/Users/riley/Applications/Infinitary.app/main.js:1:2)",
      side: "window",
      env: ENV,
    };
    const [plain] = withoutHomeFolder([error, handler(2_000, "inf:cards:list")], home);
    expect(plain).toEqual({
      ...error,
      message: "ENOENT: no such file, open '~/Library/Application Support/infinitary/x'",
      stack: "Error: ENOENT\n    at open (~/Applications/Infinitary.app/main.js:1:2)",
    });
  });
});
