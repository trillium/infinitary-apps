import { describe, expect, it } from "vitest";
import { taskProtocolFixture } from "../../../tests/helpers/taskProtocol";
import { TIMELINE_CAP } from "./timelineCompaction";

// The captain's words (FORK-1265, fast-path-press): "Off restores the priority the task had
// before, from the history entry the press wrote; normal when none."
describe("the captain's fast path on a task record", () => {
  function fixture() {
    const f = taskProtocolFixture();
    f.tasks.create({ id: "work", title: "Build the contacts sync", prompt: "", repoId: "r1" });
    return f;
  }

  it("writes priority 0 with one history line naming the panel, and leaving restores High", () => {
    const f = fixture();
    try {
      f.tasks.updateFields("work", { priority: 1 }, "host");
      expect(f.tasks.setFastPath("work", true, { actor: "captain", panel: "Tasks" })).toEqual({
        ok: true,
        changed: true,
      });
      expect(f.tasks.get("work")?.priority).toBe(0);
      const entry = f.tasks.timeline("work").filter((e) => e.data?.fastPath === "on");
      expect(entry.map((e) => [e.actor, e.data?.from, e.data?.panel])).toEqual([
        ["captain", 1, "Tasks"],
      ]);
      expect(f.tasks.setFastPath("work", true, { actor: "captain" })).toEqual({
        ok: true,
        changed: false,
      });
      expect(f.tasks.setFastPath("work", false, { actor: "captain" })).toEqual({
        ok: true,
        changed: true,
      });
      expect(f.tasks.get("work")?.priority).toBe(1);
      expect(f.tasks.setFastPath("work", false, { actor: "captain" })).toEqual({
        ok: true,
        changed: false,
      });
    } finally {
      f.protocol.dispose();
      f.db.close();
    }
  });

  it("goes to normal when no priority other than 0 was ever written, and to the last one after a leave", () => {
    const f = fixture();
    try {
      f.tasks.updateFields("work", { priority: 0 }, "host");
      f.tasks.setFastPath("work", false, { actor: "captain" });
      expect(f.tasks.get("work")?.priority).toBe(2);
      f.tasks.updateFields("work", { priority: 3 }, "host");
      f.tasks.setFastPath("work", true, { actor: "captain" });
      f.tasks.setFastPath("work", false, { actor: "captain" });
      expect(f.tasks.get("work")?.priority).toBe(3);
      f.tasks.updateFields("work", { priority: 0 }, "host");
      f.tasks.setFastPath("work", false, { actor: "captain" });
      expect(f.tasks.get("work")?.priority).toBe(3);
    } finally {
      f.protocol.dispose();
      f.db.close();
    }
  });

  it("restores the priority the first mate set after the press, not the one the press replaced", () => {
    const f = fixture();
    try {
      f.tasks.updateFields("work", { priority: 1 }, "host");
      f.tasks.setFastPath("work", true, { actor: "captain" });
      f.tasks.updateFields("work", { priority: 2 }, "host");
      f.tasks.updateFields("work", { priority: 0 }, "host");
      f.tasks.setFastPath("work", false, { actor: "captain" });
      expect(f.tasks.get("work")?.priority).toBe(2);
    } finally {
      f.protocol.dispose();
      f.db.close();
    }
  });

  // docs/task-retention.md, "What is bounded": past the cap an ordinary note folds, so the
  // press's line is kept (`KEPT_KEYS`) or a leave reads the priority it replaced as never written.
  it("restores the priority the press replaced on a task whose history is past the compaction cap", () => {
    const f = taskProtocolFixture();
    try {
      f.tasks.create({
        id: "long",
        title: "Build the contacts sync",
        prompt: "",
        repoId: "r1",
        priority: 1,
      });
      f.tasks.setFastPath("long", true, { actor: "captain" });
      for (let line = 0; line <= TIMELINE_CAP; line += 1)
        f.tasks.noteProgress("long", `Read the build log again, part ${line}.`);
      expect(f.tasks.timeline("long").some((e) => e.kind === "compacted")).toBe(true);
      f.tasks.setFastPath("long", false, { actor: "captain" });
      expect(f.tasks.get("long")?.priority).toBe(1);
    } finally {
      f.protocol.dispose();
      f.db.close();
    }
  });

  it("refuses a task that is not here and one that is closed, writing nothing", () => {
    const f = fixture();
    try {
      expect(f.tasks.setFastPath("missing", true, { actor: "captain" })).toEqual({
        ok: false,
        text: "Cannot change the fast path of missing: that task is not here.",
      });
      f.tasks.close("work", { status: "done", reason: "settled", actor: "host" });
      const result = f.tasks.setFastPath("work", true, { actor: "captain" });
      expect(result).toEqual({
        ok: false,
        text: "Cannot change the fast path of work: that task is not open or active.",
      });
      expect(f.tasks.get("work")?.priority).toBe(2);
    } finally {
      f.protocol.dispose();
      f.db.close();
    }
  });
});
