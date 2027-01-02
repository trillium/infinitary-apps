import { NO_POLICY } from "@shared/managedPolicy";
import { expect, test } from "vitest";
import { fakeSessionFactory } from "../../../tests/helpers/fakeSession";
import { framedPlaced } from "../../../tests/helpers/framedLink";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import type { SessionEvent, SessionFactory, SessionSpec } from "../session/session";
import { OrgTelemetry } from "./orgTelemetry";

/**
 * The fork's hot swap plan (2026-12-30), part 6: a restart of the app reads "no
 * cut turn". The crew learns that a turn still runs in a crew host from the one
 * event the session kept for its first listener; sent its waiting words instead,
 * that turn refuses them and the task fails.
 */
test("the crew is the first to hear that a held conversation is in a turn, before the organization's telemetry listens", async () => {
  const held = framedPlaced("task-1", []);
  held.adopt(
    {
      task: "task-1",
      open: true,
      closed: false,
      seq: 7,
      running: { turn: 1, orderId: "rows:2:8fd0a48f" },
    },
    true,
  );
  const telemetry = new OrgTelemetry({
    dataDir: scratchDir("org-held-"),
    version: "0.8.24",
    computer: "home",
    managed: () => null,
    refreshManaged: async () => {},
    policy: () => ({ sources: [], effective: NO_POLICY }),
    lastRunEndedUnexpectedly: false,
    roleOf: () => "crewmate",
    workKindOf: () => null,
    taskKeyOf: () => null,
  });
  const holding: SessionFactory = { ...fakeSessionFactory("claude"), open: async () => held };
  const { claude } = telemetry.factories({ claude: holding });
  const session = await claude.open({
    owner: "task-1",
    model: { provider: "anthropic-claude", id: "claude-haiku-5-5" },
  } as Partial<SessionSpec> as SessionSpec);

  const heard: SessionEvent[] = [];
  session.subscribe((event) => heard.push(event));
  expect(heard).toEqual([{ type: "continuation_started", order: "rows:2:8fd0a48f" }]);
});
