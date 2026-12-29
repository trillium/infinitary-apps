import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { LoadLine } from "./loadLine";
import { type ProcessReading, processesFromPs } from "./processResources";

// Identities are recorded Mac metadata from processResources.test.ts.
const identities =
  processesFromPs(`  118 1 118 1:17.87 45040 Tue Oct 27 11:03:36 2026
  119 1 119 0:01.46 6320 Tue Oct 27 11:03:36 2026
`) ?? [];
const lines: LoadLine[] = [];
afterEach(() => {
  for (const line of lines.splice(0)) line.dispose();
  vi.restoreAllMocks();
});
function rowAt(rows: ProcessReading[], index: number): ProcessReading {
  const row = rows[index];
  if (!row) throw new Error("The recorded process identity is missing");
  return row;
}

// An unreadable holds file at start refuses claims only until the file can be read again.
describe("a load line whose saved holds could not be read", () => {
  const joinedAt = Date.parse("2026-11-30T05:59:00Z");
  function waiting(stateFile: string) {
    const line = new LoadLine({
      stateFile,
      processes: async () => identities,
      groupExists: () => true,
      wallClock: () => joinedAt,
    });
    lines.push(line);
    return line;
  }
  const input = { pid: rowAt(identities, 0).pid, demand: { cpu: 4, memoryBytes: 1024 ** 3 } };
  const second = { ...input, pid: rowAt(identities, 1).pid };

  it("reads an unreadable holds file again instead of treating it as empty", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const stateFile = join(scratchDir("read-recovers-"), "holds.json");
    const first = waiting(stateFile);
    await first.forTask("INF-7904").claim(input);
    first.dispose();
    const saved = readFileSync(stateFile, "utf8");
    writeFileSync(stateFile, "{ not json");
    const restarted = waiting(stateFile);
    await expect(restarted.forTask("INF-7905").claim(second)).rejects.toThrow(
      "holds could not be kept",
    );
    writeFileSync(stateFile, saved);
    await restarted.forTask("INF-7905").claim(second);
    expect(
      restarted
        .snapshot()
        .runs.map((run) => run.taskId)
        .sort(),
    ).toEqual(["INF-7904", "INF-7905"]);
  });

  it("keeps the line going when a hold read again has no join time and its folder cannot be written", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const folder = scratchDir("read-undated-");
    const stateFile = join(folder, "holds.json");
    const first = waiting(stateFile);
    await first.forTask("INF-7904").claim(input);
    first.dispose();
    const undated = JSON.parse(readFileSync(stateFile, "utf8")).map(
      ({ joined: _joined, ...held }: { joined?: number }) => held,
    );
    writeFileSync(stateFile, "{ not json");
    const restarted = waiting(stateFile);
    writeFileSync(stateFile, JSON.stringify(undated));
    chmodSync(folder, 0o500);
    try {
      restarted.reconsider();
      await restarted.written().catch(() => {});
      expect(restarted.stoppedBy()).toBeUndefined();
      expect(restarted.snapshot().runs.map((run) => run.ageMs)).toEqual([0]);
    } finally {
      chmodSync(folder, 0o700);
    }
  });
});
