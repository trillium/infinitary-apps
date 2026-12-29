import { describe, expect, it } from "vitest";
import { panelComputerLoad } from "./panelLoad";

// FORK-1267 part panel-line-read: a panel must see each computer's line, and never mistake no line for an empty one.
describe("panelComputerLoad", () => {
  it("keeps a waiting and a running run's facts and drops ids and room figures", () => {
    const projected = panelComputerLoad({
      status: "fresh",
      runs: [
        {
          id: "0b8f6a52-4d1c-4a7e-9d3b-5c2e7a1f9e64",
          taskId: "d62d2519",
          demand: { cpu: 4, memoryBytes: 8_589_934_592 },
          state: "running",
          ahead: 0,
          runningMs: 91_000,
          ageMs: 120_000,
          quietMs: 5_000,
          processesLeft: 2,
        },
        {
          id: "7c1d3e90-2b6a-4f58-8e0d-9a4b6c2d1f33",
          taskId: "a1b2c3d4",
          demand: { cpu: 2, memoryBytes: 4_294_967_296 },
          state: "waiting",
          ahead: 1,
          priority: 0,
          reason: "capacity",
          ageMs: 61_000,
          free: { cpu: 1, memoryBytes: 1_073_741_824 },
        },
      ],
    });
    expect(projected).toEqual({
      status: "fresh",
      runs: [
        {
          taskId: "d62d2519",
          state: "running",
          ahead: 0,
          demand: { cpu: 4, memoryBytes: 8_589_934_592 },
          ageMs: 120_000,
          runningMs: 91_000,
        },
        {
          taskId: "a1b2c3d4",
          state: "waiting",
          ahead: 1,
          priority: 0,
          demand: { cpu: 2, memoryBytes: 4_294_967_296 },
          reason: "capacity",
          ageMs: 61_000,
        },
      ],
    });
  });

  it("reads a computer that sent no line as unknown with no runs, not as an empty line", () => {
    const projected = panelComputerLoad(undefined);
    expect(projected).toEqual({ status: "unknown" });
    expect("runs" in projected).toBe(false);
  });

  it("keeps a stale line's last-known runs under unknown, and a fresh empty line empty", () => {
    expect(panelComputerLoad({ status: "fresh", runs: [] })).toEqual({ status: "fresh", runs: [] });
    expect(
      panelComputerLoad({
        status: "unknown",
        runs: [
          {
            id: "5e2a9c41-7b3d-4e08-a6f1-3d9c8b7a2e10",
            taskId: "f00dcafe",
            demand: { cpu: 1, memoryBytes: 2_147_483_648 },
            state: "running",
            ahead: 0,
            runningMs: 30_000,
          },
        ],
      }),
    ).toEqual({
      status: "unknown",
      runs: [
        {
          taskId: "f00dcafe",
          state: "running",
          ahead: 0,
          demand: { cpu: 1, memoryBytes: 2_147_483_648 },
          runningMs: 30_000,
        },
      ],
    });
  });

  it("says a run held for disk space waits for disk, without the free bytes", () => {
    const projected = panelComputerLoad({
      status: "fresh",
      runs: [
        {
          id: "9d4e1b73-0c2f-4a85-b6e9-1f7a3c5d8e22",
          taskId: "b0a7c0de",
          demand: { cpu: 2, memoryBytes: 4_294_967_296 },
          state: "waiting",
          ahead: 0,
          reason: "capacity",
          diskFreeBytes: 3_000_000_000,
        },
      ],
    });
    expect(projected.runs).toEqual([
      {
        taskId: "b0a7c0de",
        state: "waiting",
        ahead: 0,
        demand: { cpu: 2, memoryBytes: 4_294_967_296 },
        reason: "disk",
      },
    ]);
  });
});
