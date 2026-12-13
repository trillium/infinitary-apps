/**
 * What a connected service may press on a card, through the real
 * `CardActions` gate (docs/connector.md, "Consents"). The review of INA-118
 * found a service holding no grants could press Allow on another service's
 * connect card, and could press the Secrets and spending buttons; each stays
 * for the captain's own click.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONNECTOR_ABILITIES, CONSENT_KINDS, type ConsentKind } from "@shared/connector";
import { HOST_OPS } from "@shared/hostOps";
import { parseInvokeRequest } from "@shared/ipc";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { asTheConnector } from "../askedFromTheCommand";
import { Connector } from "../connector/connector";
import {
  ConnectorGrantRefused,
  ConnectorWindowOnly,
  isWindowOnlyButton,
} from "../connector/grants";

fakeCrewTimersEachTest();

type Harness = ReturnType<typeof setup>;

const holding =
  (...kinds: ConsentKind[]) =>
  (kind: string) =>
    kinds.includes(kind as ConsentKind);
const everything = (kind: string) => (CONSENT_KINDS as readonly string[]).includes(kind);

function press(h: Harness, card: string, action: string, holds: (kind: string) => boolean) {
  return asTheConnector("granting-service", holds, () =>
    h.supervisor.cardActions.act(card, action, "chrome"),
  );
}

function raise(
  h: Harness,
  id: string,
  action: {
    id: string;
    label: string;
    danger?: boolean;
    effect?: { kind: string; [k: string]: unknown };
  },
) {
  h.supervisor.cards.hostCards.raiseHostCard({
    id,
    title: "A question the app asks",
    meta: "the app",
    body: "<p>Go ahead?</p>",
    actions: [action as never],
  });
}

/**
 * The host operations a service may press: they only steer a task or answer
 * a retry or a decline. Every other operation in `HOST_OPS` spends, installs,
 * reaches, keeps a secret or ends started work (INA-144, findings 2, 4 and 12).
 */
const ORDINARY_OPS = [
  "retry-firstmate",
  "try-again",
  "decline-plugin",
  "decline-project-change",
  "plan-queue",
  "keep-delivery",
  "decline-project",
  "decline-offer",
  "continue-task",
  "backlog-task",
  "start-task",
  "ask-again",
  "confirm-required-action",
  "defer-required-action",
  "stop-at-cost",
];

/**
 * The reason each window-only button's refusal gives the program
 * (docs/connector.md, "Consents"): an open button's screen is not a setting,
 * so it must not read as one, and the other two kinds name their own.
 */
const WHY = {
  sets: "sets what a service may do, spend or keep secret",
  standing: "makes the captain's yes standing for later writes",
  screen: "opens a window screen only the captain opens",
} as const;

function refusal(h: Harness, card: string): unknown {
  try {
    press(h, card, "go", everything);
  } catch (error) {
    return error;
  }
  return undefined;
}

function expectReason(error: unknown, reason: keyof typeof WHY) {
  expect(error).toBeInstanceOf(ConnectorWindowOnly);
  const message = (error as Error).message;
  for (const [kind, words] of Object.entries(WHY)) {
    if (kind === reason) expect(message).toContain(words);
    else expect(message).not.toContain(words);
  }
}

describe("a connected service pressing a button only the window presses", () => {
  it.each(HOST_OPS.filter((op) => !ORDINARY_OPS.includes(op)))(
    "refuses host operation %s even with every grant held, says it sets what a service may do, and leaves the card up",
    (op) => {
      const h = setup(fakeCrewmate());
      raise(h, "card-window-only", { id: "go", label: "Go", effect: { kind: "host", op } });

      expectReason(refusal(h, "card-window-only"), "sets");

      expect(h.supervisor.cards.get("card-window-only")).toBeDefined();
    },
  );

  it.each(ORDINARY_OPS)("lets a service press host operation %s past the window gate", (op) => {
    expect(isWindowOnlyButton({ effect: { kind: "host", op } } as never)).toBe(false);
  });

  it.each([
    [
      "a standing write",
      { kind: "request_write", ask: "w1", standing: "Post replies." },
      "standing",
    ],
    ["Open settings", { kind: "open", target: "settings" }, "screen"],
    ["Open subscriptions", { kind: "open", target: "subscriptions" }, "screen"],
    ["Add account", { kind: "open", target: "subscriptions", addAccount: "anthropic" }, "screen"],
    ["Update now", { kind: "open", target: "settings", updateNow: "alpha" }, "screen"],
  ] as const)(
    "refuses %s even with every grant held, says why as its kind, and leaves the card up",
    (_name, effect, reason) => {
      const h = setup(fakeCrewmate());
      raise(h, "card-window-effect", { id: "go", label: "Go", effect });

      expectReason(refusal(h, "card-window-effect"), reason);

      expect(h.supervisor.cards.get("card-window-effect")).toBeDefined();
    },
  );
});

describe("a connected service pressing a consent", () => {
  it("presses a danger button only on the danger grant, and no other grant opens it", () => {
    const h = setup(fakeCrewmate());
    raise(h, "card-danger", { id: "drop", label: "Drop it", danger: true });

    const refusal = (() => {
      try {
        press(h, "card-danger", "drop", holding("merge", "discard"));
      } catch (error) {
        return error;
      }
    })();
    expect(refusal).toBeInstanceOf(ConnectorGrantRefused);
    expect((refusal as ConnectorGrantRefused).kind).toBe("danger");
    expect(h.supervisor.cards.get("card-danger")).toBeDefined();

    press(h, "card-danger", "drop", holding("danger"));
    expect(h.supervisor.cards.get("card-danger")?.status).not.toBe("ready");
  });

  it("ends started work only on the danger grant, however the stop reaches the host", async () => {
    const h = setup(fakeCrewmate());
    const { taskId } = await h.supervisor.intake.commission({
      title: "Stop it",
      intent: intentOf("stop it"),
    });
    await tick();

    const refused = asTheConnector("granting-service", holding("merge", "discard"), () =>
      h.supervisor.hostOps.runTaskOp(taskId, "stop-task"),
    );
    expect(refused).toContain("danger");
    expect(h.tasks.get(taskId)?.status).toBe("active");

    const allowed = asTheConnector("granting-service", holding("danger"), () =>
      h.supervisor.hostOps.runTaskOp(taskId, "stop-task"),
    );
    expect(allowed).toBeUndefined();
  });

  it("refuses a validation approval to a service holding no validation grant, read from the task's open request", async () => {
    const h = setup(fakeCrewmate());
    const { taskId } = await h.supervisor.intake.commission({
      title: "Prove it",
      intent: intentOf("prove it"),
    });
    await tick();
    const record = h.tasks.get(taskId);
    vi.spyOn(h.tasks, "get").mockImplementation((id: string) =>
      id === taskId && record
        ? ({
            ...record,
            delivery: {
              ...record.delivery,
              liveValidation: {
                permissions: [{ state: "requested", decision: { card: "card-proof", offer: "x" } }],
              },
            },
          } as never)
        : undefined,
    );
    h.supervisor.cards.put({
      id: "card-proof",
      taskId,
      author: "crewmate",
      priority: 10,
      title: "Run the check?",
      meta: "",
      body: "<p>Run it once.</p>",
      actions: [{ id: "yes", label: "Run it" }],
      status: "ready",
      createdAt: 1,
      width: "regular",
    });

    const refusal = (() => {
      try {
        press(h, "card-proof", "yes", holding("merge", "allows"));
      } catch (error) {
        return error;
      }
    })();

    expect(refusal).toBeInstanceOf(ConnectorGrantRefused);
    expect((refusal as ConnectorGrantRefused).kind).toBe("validation");
  });
});

/** The connector's own tools over the real card gate, not a stand-in (INA-144, finding 12). */
describe("the connector's tools over the real card gate", () => {
  const rpc = (name: string, args: unknown) =>
    JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    });

  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function connect(h: Harness, grants: string[]) {
    const dir = mkdtempSync(join(tmpdir(), "infinitary-connector-real-"));
    dirs.push(dir);
    const connector = new Connector({
      dataDir: dir,
      host: { note: () => ({}) },
      raiseCard: () => {},
      withdrawCard: () => {},
    });
    connector.bind(async (channel, args) => {
      switch (channel) {
        case "inf:cards:list":
          return h.supervisor.cards.ended.stack();
        case "inf:cards:act": {
          const [card, action, source, value, submission] = args as [
            string,
            string,
            "chrome",
            never,
            never,
          ];
          return h.supervisor.cardActions.act(card, action, source, value, submission);
        }
        case "inf:cards:close":
          h.supervisor.close(args[0] as string);
          return {};
        case "inf:cards:reply": {
          // Admitted as the core's dispatch admits it, so the channel's own schema reads the reply.
          const [card, payload, submission] = parseInvokeRequest("inf:cards:reply", args);
          return h.supervisor.cardActions.replyFromView(card, payload, submission, null);
        }
        default:
          throw new Error(`unstood channel ${channel}`);
      }
    });
    return (async () => {
      await connector.handle(
        "svc",
        JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      );
      connector.allow("svc", [
        { name: "abilities", values: [...CONNECTOR_ABILITIES], changed: true },
        { name: "grants", values: grants, changed: true },
      ]);
      const call = async (name: string, args: unknown) => {
        const out = JSON.parse(await connector.handle("svc", rpc(name, args)));
        return (out.result ?? out.error) as { isError?: boolean; content: { text: string }[] };
      };
      return Object.assign(call, { connector });
    })();
  }

  const versionOf = (h: Harness, id: string) => {
    const card = h.supervisor.cards.get(id);
    return `${card?.offerId ?? ""}/${card?.lifecycleId ?? ""}`;
  };

  it("refuses a Merge to a service without the merge grant and keeps the pick", async () => {
    const h = setup(fakeCrewmate());
    raise(h, "card-ship", {
      id: "merge",
      label: "Merge",
      effect: { kind: "merge", after: "close" },
    });
    const call = await connect(h, ["discard"]);

    const result = await call("choose", {
      card: "card-ship",
      version: versionOf(h, "card-ship"),
      button: "merge",
    });

    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain("merge grant");
    expect(call.connector.store.views()[0]?.picks).toMatchObject([
      { card: "card-ship", action: "merge", kind: "merge" },
    ]);
    expect(h.supervisor.cards.get("card-ship")?.status).toBe("ready");
  });

  it("refuses a step card's Decline without the required-action grant", async () => {
    const h = setup(fakeCrewmate());
    const { taskId } = await h.supervisor.intake.commission({
      title: "A step only you can do",
      intent: intentOf("step"),
    });
    await tick();
    const record = h.tasks.get(taskId);
    vi.spyOn(h.tasks, "get").mockImplementation((id: string) =>
      id === taskId && record
        ? ({
            ...record,
            delivery: { ...record.delivery, captainAction: { state: "waiting" } },
          } as never)
        : undefined,
    );
    h.supervisor.cards.put({
      id: "card-step",
      taskId,
      author: "host",
      priority: 10,
      title: "Do this step",
      meta: "",
      body: "<p>Only you can.</p>",
      actions: [{ id: "no", label: "Decline", declines: true }],
      status: "ready",
      createdAt: 1,
      width: "regular",
    });
    const call = await connect(h, ["danger", "merge"]);

    const result = await call("choose", {
      card: "card-step",
      version: versionOf(h, "card-step"),
      button: "no",
    });

    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain("required_action grant");
    expect(h.supervisor.cards.get("card-step")?.status).toBe("ready");
  });

  it("refuses to close a live note, which the window would only put aside", async () => {
    const h = setup(fakeCrewmate());
    h.supervisor.cards.hostCards.raiseHostCard({
      id: "card-note",
      title: "A note",
      meta: "the app",
      body: "<p>Read this.</p>",
      actions: [],
    });
    const call = await connect(h, []);

    const result = await call("close_card", { card: "card-note" });

    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain("still live");
    expect(h.supervisor.cards.shown("card-note")).toBeDefined();
  });

  // Source: the goal of FORK-458, that a program's reply with answers reaches the card's author
  // as the window's reply with answers does.
  it("brings a reply's answers to the first mate as the window's reply does, and presses nothing", async () => {
    const h = setup(fakeCrewmate());
    const heard = vi.fn();
    h.supervisor.setFirstmateHooks({
      notifyOp: vi.fn(),
      retryConverse: vi.fn(),
      converseAboutCard: heard,
    });
    const id = h.supervisor.cards.addFirstmateCard({
      id: "tonight-export",
      title: "Start tonight's export?",
      body: `<fieldset><legend>Where should tonight's export go?</legend>
<label><input type="radio" name="target" value="new-bucket" required> The new bucket</label>
<label><input type="radio" name="target" value="old-bucket" required> The old bucket</label>
</fieldset>
<fieldset><legend>Keep a copy in the old bucket for a week?</legend>
<label><input type="radio" name="keep_copy" value="yes" data-inf-recommended> Yes, keep a copy</label>
<label><input type="radio" name="keep_copy" value="no"> No</label>
</fieldset>`,
      actions: [
        { id: "start", label: "Start the export", default: true },
        { id: "later", label: "Not tonight" },
      ],
    });
    h.supervisor.cards.closeOut({ kind: "firstmate" }, "turn-end");
    const call = await connect(h, []);

    const result = await call("reply", {
      card: id,
      words: "The new bucket, once the old one is backed up.",
      answers: [{ name: "target", values: ["new-bucket"] }],
    });

    expect(result.isError).toBeUndefined();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(heard.mock.calls[0]?.[1]).toBe(
      [
        "The new bucket, once the old one is backed up.",
        "Current settings (context, not permission):",
        '- target: "The new bucket" (new-bucket), changed',
        '- keep_copy: skipped, default "Yes, keep a copy" (yes), as proposed',
      ].join("\n"),
    );
    expect(h.supervisor.cards.get(id)?.status).toBe("ready");
  });
});
