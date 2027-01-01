/**
 * What a connected service may press on a card, through the real
 * `CardActions` gate (docs/connector.md, "Consents"). The review of INA-118
 * found a service holding no grants could press Allow on another service's
 * connect card, and could press the Secrets and spending buttons. The captain
 * then asked that a program press every button on the grants they choose
 * (FORK-663), so each such button opens on a consent of its own and stays
 * refused without it, and that what the app spends, signs in, installs or
 * stops each have their own (FORK-696).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ShellEffect } from "@shared/cards";
import { CONNECTOR_ABILITIES, CONSENT_KINDS, type ConsentKind } from "@shared/connector";
import { KIND_WORDS } from "@shared/connectorWords";
import { HOST_OPS } from "@shared/hostOps";
import { parseInvokeRequest } from "@shared/ipc";
import type { WindowRunResult } from "@shared/windowRun";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  SETTLE_DISCARD,
  SETTLE_MERGE,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { asTheConnector } from "../askedFromTheCommand";
import { cardHolds } from "../connector/cardGate";
import { Connector } from "../connector/connector";
import { ConnectorGrantRefused, ConnectorWindowOnly } from "../connector/grants";
import { seedTask } from "../tasks/seedTask";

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
 * The host operations that need no consent: they only steer a task or answer
 * a retry or a decline (INA-144, findings 2, 4 and 12).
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
  "stop-at-cost",
];

/** The consent each other operation asks for; one not named here asks for `app` (FORK-663). */
const CONSENT_OPS: Record<string, ConsentKind[]> = {
  "confirm-required-action": ["required_action"],
  "defer-required-action": ["required_action"],
  "secrets-decision": ["secrets"],
  "connector-allow": ["connector"],
  "connector-decline": ["connector"],
  "stop-task": ["stop"],
  "interrupt-firstmate": ["stop"],
  "keep-going-on-credits": ["spend"],
  "use-saved-reset": ["spend"],
  "use-saved-resets": ["spend"],
  "decline-move-back": ["spend"],
  "spent-start-answer": ["spend"],
  "allow-cost": ["spend"],
  "lift-cost-limit": ["spend"],
  "keep-sandbox": ["spend"],
  "restore-account": ["account"],
  "use-setup-token": ["account"],
  "mint-setup-token": ["account"],
  "switch-claude-account": ["account"],
  "add-plugin": ["install"],
  "update-computer": ["install"],
};

/**
 * The buttons no grant opens, and the words of each refusal: a press carries
 * neither what Secrets reads from the window's own fields nor an
 * administrator's password (docs/connector.md, "Consents").
 */
const IN_PERSON_OPS: Record<string, string> = {
  "secrets-keep": "types or ticks in the window's own fields",
  "secrets-bring": "types or ticks in the window's own fields",
  "restart-fseventsd": "an administrator's password",
  "restart-fseventsd-automatic": "an administrator's password",
  "turn-off-fseventsd-automatic": "an administrator's password",
  "run-terminal-step": "a terminal on a computer the step names",
  // Upstream v0.8.22: only the captain's own press on its card changes a setting.
  "change-setting": "setting",
  // Upstream v0.8.25: a lasting yes that sends a project's code to a cloud account.
  "allow-cloud": "setting",
};

/** What `card` marks on the button, read as the same service the press is made as. */
const marked = (h: Harness, card: string, holds: (kind: string) => boolean) =>
  asTheConnector("granting-service", holds, () =>
    cardHolds({ cards: h.supervisor.cards, options: { tasks: h.tasks } }, card),
  ).get("go");

function refusal(h: Harness, card: string, holds: (kind: string) => boolean): unknown {
  try {
    press(h, card, "go", holds);
  } catch (error) {
    return error;
  }
  return undefined;
}

/**
 * A button that asks for `kinds` is marked and refused while any one is
 * missing, whatever else is held, and neither marked nor refused with exactly
 * those held.
 */
function expectAsks(effect: { kind: string; [k: string]: unknown }, kinds: ConsentKind[]) {
  const h = setup(fakeCrewmate());
  raise(h, "card-consent", { id: "go", label: "Go", effect });
  for (const missing of kinds) {
    const others = (kind: string) => everything(kind) && kind !== missing;
    expect(marked(h, "card-consent", others)).toEqual({ lacks: [missing] });
    const error = refusal(h, "card-consent", others);
    expect(error).toBeInstanceOf(ConnectorGrantRefused);
    expect((error as ConnectorGrantRefused).lacks).toEqual([missing]);
    expect(h.supervisor.cards.get("card-consent")?.status).toBe("ready");
  }
  expect(marked(h, "card-consent", () => false)).toEqual({ lacks: kinds });
  expect(marked(h, "card-consent", holding(...kinds))).toBeUndefined();
  return { h, pressed: () => refusal(h, "card-consent", holding(...kinds)) };
}

const isRefusal = (error: unknown) =>
  error instanceof ConnectorGrantRefused || error instanceof ConnectorWindowOnly;

describe("a connected service pressing the app's own buttons", () => {
  it.each(ORDINARY_OPS)("asks no consent for host operation %s", (op) => {
    const h = setup(fakeCrewmate());
    raise(h, "card-ordinary", { id: "go", label: "Go", effect: { kind: "host", op } });
    expect(marked(h, "card-ordinary", () => false)).toBeUndefined();
    expect(isRefusal(refusal(h, "card-ordinary", () => false))).toBe(false);
  });

  it.each(HOST_OPS.filter((op) => !ORDINARY_OPS.includes(op) && !(op in IN_PERSON_OPS)))(
    "marks and refuses host operation %s without its consent, and lets a service holding it press",
    (op) => {
      const { pressed } = expectAsks({ kind: "host", op }, CONSENT_OPS[op] ?? ["app"]);
      expect(isRefusal(pressed())).toBe(false);
    },
  );

  it.each([
    [
      "a standing write",
      { kind: "request_write", ask: "w1", standing: "Post replies." },
      ["request_write", "standing"],
    ],
    ["Open settings", { kind: "open", target: "settings" }, ["app"]],
    ["Open subscriptions", { kind: "open", target: "subscriptions" }, ["app"]],
    ["Add account", { kind: "open", target: "subscriptions", addAccount: "anthropic" }, ["app"]],
    ["Update now", { kind: "open", target: "settings", updateNow: "alpha" }, ["app"]],
  ] as [string, { kind: string; [k: string]: unknown }, ConsentKind[]][])(
    "marks and refuses %s without its consent, and lets a service holding it press",
    (_name, effect, kinds) => {
      const { pressed } = expectAsks(effect, kinds);
      expect(isRefusal(pressed())).toBe(false);
    },
  );

  it.each(Object.entries(IN_PERSON_OPS))(
    "marks host operation %s as the person's with every grant held, refuses it as needing %s and leaves the card up",
    (op, words) => {
      const h = setup(fakeCrewmate());
      raise(h, "card-in-person", { id: "go", label: "Go", effect: { kind: "host", op } });

      expect(marked(h, "card-in-person", everything)?.windowOnly).toBeDefined();
      const error = refusal(h, "card-in-person", everything);
      expect(error).toBeInstanceOf(ConnectorWindowOnly);
      expect((error as Error).message).toContain(words);
      expect(h.supervisor.cards.get("card-in-person")?.status).toBe("ready");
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
    expect((refusal as ConnectorGrantRefused).lacks).toEqual(["danger"]);
    expect(h.supervisor.cards.get("card-danger")).toBeDefined();

    press(h, "card-danger", "drop", holding("danger"));
    expect(h.supervisor.cards.get("card-danger")?.status).not.toBe("ready");
  });

  // `danger` stopped a task before `stop` was a consent of its own (FORK-696), so it still does.
  it.each(["stop", "danger"] as const)(
    "ends started work only on the stop or the danger grant, however the stop reaches the host: %s",
    async (grant) => {
      const h = setup(fakeCrewmate());
      const { taskId } = await h.supervisor.intake.commission({
        title: "Stop it",
        intent: intentOf("stop it"),
      });
      await tick();

      const refused = asTheConnector("granting-service", holding("merge", "discard", "app"), () =>
        h.supervisor.hostOps.runTaskOp(taskId, "stop-task"),
      );
      expect(refused).toContain("holds no stop grant");
      expect(h.tasks.get(taskId)?.status).toBe("active");

      const allowed = asTheConnector("granting-service", holding(grant), () =>
        h.supervisor.hostOps.runTaskOp(taskId, "stop-task"),
      );
      expect(allowed).toBeUndefined();
    },
  );

  it("never drops a task on the stop grant", async () => {
    const h = setup(fakeCrewmate());
    const { taskId } = await h.supervisor.intake.commission({
      title: "Keep it",
      intent: intentOf("keep it"),
    });
    await tick();

    const refused = asTheConnector("granting-service", holding("stop"), () =>
      h.supervisor.hostOps.runTaskOp(taskId, "drop-task"),
    );

    expect(refused).toContain("danger");
    expect(h.tasks.get(taskId)?.status).toBe("active");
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

    expect(
      asTheConnector("granting-service", holding("merge", "allows"), () =>
        cardHolds({ cards: h.supervisor.cards, options: { tasks: h.tasks } }, "card-proof"),
      ).get("yes"),
    ).toEqual({ lacks: ["validation"] });
    const refusal = (() => {
      try {
        press(h, "card-proof", "yes", holding("merge", "allows"));
      } catch (error) {
        return error;
      }
    })();

    expect(refusal).toBeInstanceOf(ConnectorGrantRefused);
    expect((refusal as ConnectorGrantRefused).lacks).toEqual(["validation"]);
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

  const opensAll = async (): Promise<WindowRunResult> => ({ ran: true, message: "ran" });

  function connect(
    h: Harness,
    grants: string[],
    opens: (effect: ShellEffect | null) => Promise<WindowRunResult> = opensAll,
  ) {
    const dir = mkdtempSync(join(tmpdir(), "infinitary-connector-real-"));
    dirs.push(dir);
    const connector = new Connector({
      dataDir: dir,
      host: {
        note: () => ({}),
        holds: (card) =>
          cardHolds({ cards: h.supervisor.cards, options: { tasks: h.tasks } }, card),
      },
      raiseCard: () => {},
      withdrawCard: () => {},
    });
    connector.opensThrough(opens);
    connector.bind(async (channel, args) => {
      switch (channel) {
        case "inf:cards:list":
          return h.supervisor.cards.ended.stack();
        case "inf:cards:past":
          return h.supervisor.cards.past(args[0] as string) ?? null;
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
        case "inf:connector:allowed": {
          const [service, change] = parseInvokeRequest("inf:connector:allowed", args);
          connector.tick(service, change);
          return {};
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

  const readOf = async (call: Awaited<ReturnType<typeof connect>>, name: string, args: unknown) =>
    JSON.parse((await call(name, args)).content[0]?.text ?? "");

  // Source: the report that choose refused a Merge no read had marked, and the captain's answer
  // that a program presses every button, Merge and Discard included, on the grants they tick (FORK-663).
  it.each([
    ["merge", { id: "go", label: "Merge", default: true, effect: SETTLE_MERGE }, ["merge"], "done"],
    [
      "discard",
      { id: "go", label: "Discard", danger: true, effect: SETTLE_DISCARD },
      ["discard", "danger"],
      "dropped",
    ],
  ] as const)(
    "marks a task's %s on card and cards until Settings ticks what it takes, then runs it",
    async (_name, button, kinds, ends) => {
      const h = setup(fakeCrewmate());
      seedTask(h.tasks, { id: "ship", title: "Ship it", status: "idle", worktreeDir: "/ship" });
      vi.spyOn(h.supervisor.facts, "taskDelivery").mockReturnValue("local-only");
      const id = h.supervisor.addFirstmateCard({
        requiredActions: [],
        taskId: "ship",
        title: "Settle",
        body: "<p>Pick the course to take.</p>",
        actions: [button, { id: "wait", label: "Not now", declines: true }],
      });
      const call = await connect(
        h,
        CONSENT_KINDS.filter((kind) => !(kinds as readonly string[]).includes(kind)),
      );
      const choose = () => call("choose", { card: id, version: versionOf(h, id), button: "go" });

      const marks = async () =>
        Object.fromEntries(
          (await readOf(call, "card", { card: id })).actions.map(
            (one: { id: string; needs_grant?: string[] }) => [one.id, one.needs_grant ?? "open"],
          ),
        );

      expect(await marks()).toEqual({ go: kinds, wait: "open" });
      const listed = await readOf(call, "cards", {});
      expect(listed.cards[0]).toMatchObject({ id, held_back: { go: { needs_grant: kinds } } });
      expect(Object.keys(listed.cards[0].held_back)).toEqual(["go"]);
      const refused = await choose();
      expect(refused.isError).toBe(true);
      // Every tick it takes is named at once, so one trip to Settings is enough.
      expect(refused.content[0]?.text).toContain(
        `tick ${kinds.map((kind) => `"${KIND_WORDS[kind]()}"`).join(" and ")} for it there`,
      );
      expect(h.tasks.get("ship")?.status).toBe("active");

      for (const grant of kinds) expect(call.connector.tick("svc", { grant, on: true })).toBe(true);

      expect(await marks()).toEqual({ go: "open", wait: "open" });
      expect((await readOf(call, "cards", {})).cards[0]).not.toHaveProperty("held_back");
      const pressed = await choose();
      expect(pressed.isError, pressed.content[0]?.text).toBeUndefined();
      await vi.waitFor(() => expect(h.tasks.get("ship")?.status).toBe(ends));
    },
  );

  // Source: the captain's words on FORK-663, that the grants stay theirs to choose: a service
  // connected before the newer consents, holding every older one, presses none of the buttons they open.
  it("opens none of the newer buttons to a service holding every older grant", async () => {
    const h = setup(fakeCrewmate());
    h.supervisor.cards.hostCards.raiseHostCard({
      id: "card-app",
      title: "An account ran out",
      meta: "the app",
      body: "<p>Choose what it uses next.</p>",
      actions: [
        { id: "settings", label: "Open Settings", effect: { kind: "open", target: "settings" } },
        { id: "spend", label: "Allow more", effect: { kind: "host", op: "allow-cost", arg: "t1" } },
        {
          id: "secret",
          label: "Allow",
          effect: { kind: "host", op: "secrets-decision", arg: "p" },
        },
        {
          id: "program",
          label: "Allow",
          effect: { kind: "host", op: "connector-allow", arg: "x" },
        },
        {
          id: "rule",
          label: "Yes, and make it standing",
          effect: { kind: "request_write", ask: "w1", standing: "Post replies." },
        },
      ],
    });
    const call = await connect(h, [
      "merge",
      "discard",
      "request_write",
      "allows",
      "validation",
      "required_action",
      "browser",
      "integration",
      "danger",
    ]);

    const read = await readOf(call, "card", { card: "card-app" });

    expect(
      Object.fromEntries(
        read.actions.map((one: { id: string; needs_grant?: string[] }) => [
          one.id,
          one.needs_grant,
        ]),
      ),
    ).toEqual({
      settings: ["app"],
      spend: ["spend"],
      secret: ["secrets"],
      program: ["connector"],
      rule: ["standing"],
    });
    for (const button of ["settings", "spend", "secret", "program", "rule"]) {
      const result = await call("choose", {
        card: "card-app",
        version: versionOf(h, "card-app"),
        button,
      });
      expect(result.isError).toBe(true);
    }
    expect(h.supervisor.cards.get("card-app")?.status).toBe("ready");
  });

  // Source: the review of FORK-663, which found a ticked program's press on a button whose work a
  // page does closed the card with no page opened. The captain's own press opens it in the window.
  describe("a press that opens a page", () => {
    const ADDRESS = "https://studio.example.ts.net/c/private-key";
    const opening = [
      {
        name: "Add account",
        effect: { kind: "open", target: "subscriptions", addAccount: "anthropic" },
        opened: { kind: "open", target: "subscriptions", addAccount: "anthropic" },
        grant: "app",
      },
      {
        name: "Restore an account",
        effect: { kind: "host", op: "restore-account", arg: "acct_codex" },
        opened: { kind: "open", target: "subscriptions", restoreAccountId: "acct_codex" },
        grant: "account",
      },
      {
        name: "Make a setup token",
        effect: { kind: "host", op: "mint-setup-token", arg: "acct_claude" },
        opened: {
          kind: "open",
          target: "subscriptions",
          mintToken: { name: "private-login", computer: "mini" },
        },
        grant: "account",
      },
      {
        name: "Use a saved reset",
        effect: { kind: "host", op: "use-saved-reset", arg: "acct_codex" },
        opened: { kind: "open", target: "subscriptions", useSavedReset: "acct_codex" },
        grant: "spend",
      },
      {
        name: "Use saved resets from now on",
        effect: { kind: "host", op: "use-saved-resets", arg: "acct_codex" },
        opened: { kind: "open", target: "subscriptions", useSavedResets: "acct_codex" },
        grant: "spend",
      },
      {
        name: "Open the page",
        effect: { kind: "host", op: "open-card-page", arg: "page-1" },
        opened: { kind: "open", target: "card-page", cardPage: { address: ADDRESS } },
        grant: "app",
      },
    ] as const;

    function offer(one: (typeof opening)[number]) {
      const h = setup(fakeCrewmate());
      h.supervisor.hostOps.setSetupTokenMint(() => ({ name: "private-login", computer: "mini" }));
      h.supervisor.hostOps.setCardPages({ open: () => ADDRESS, end: vi.fn(), gather: () => "" });
      raise(h, "card-opens", { id: "go", label: one.name, effect: one.effect });
      return {
        h,
        choose: (call: Awaited<ReturnType<typeof connect>>) =>
          call("choose", { card: "card-opens", version: versionOf(h, "card-opens"), button: "go" }),
      };
    }

    it.each(opening)(
      "hands the whole of $name to the window and tells the program the page alone",
      async (one) => {
        const { h, choose } = offer(one);
        const handed: (ShellEffect | null)[] = [];
        const call = await connect(h, [one.grant], async (effect) => {
          handed.push(effect);
          return { ran: true, message: "ran" };
        });

        const pressed = await choose(call);

        expect(pressed.isError, pressed.content[0]?.text).toBeUndefined();
        expect(handed).toEqual([null, one.opened]);
        expect(h.supervisor.cards.get("card-opens")?.status).not.toBe("ready");
        const said = pressed.content[0]?.text ?? "";
        expect(said).toContain(`opened ${one.opened.target} in Infinitary's window`);
        for (const secret of [ADDRESS, "private-login", "acct_codex"])
          expect(said).not.toContain(secret);
      },
    );

    it.each(opening)("leaves $name on its card when no window can open it", async (one) => {
      const { h, choose } = offer(one);
      const handed: (ShellEffect | null)[] = [];
      const call = await connect(h, [one.grant], async (effect) => {
        handed.push(effect);
        return { ran: false, why: "closed", message: "Infinitary is not open on this computer." };
      });

      const refused = await choose(call);

      expect(refused.isError).toBe(true);
      expect(refused.content[0]?.text).toContain("Infinitary is not open on this computer.");
      expect(refused.content[0]?.text).toContain("Nothing was pressed");
      expect(handed).toEqual([null]);
      expect(h.supervisor.cards.get("card-opens")?.status).toBe("ready");
    });

    it("says which tick is missing, and asks no window, when the program may not press it", async () => {
      const { h, choose } = offer(opening[0]);
      const opens = vi.fn(opensAll);
      const call = await connect(h, [], opens);

      const refused = await choose(call);

      expect(refused.content[0]?.text).toContain(`tick "${KIND_WORDS.app()}"`);
      expect(call.connector.store.views()[0]?.picks).toMatchObject([
        { card: "card-opens", action: "go", kind: "app" },
      ]);
      expect(opens).not.toHaveBeenCalled();
    });

    it("says the window did not open it when the press ran and the window then refused", async () => {
      const { h, choose } = offer(opening[5]);
      const call = await connect(h, ["app"], async (effect) =>
        effect
          ? { ran: false, message: "This page could not be opened." }
          : { ran: true, message: "ran" },
      );

      const pressed = await choose(call);

      expect(pressed.isError).toBeUndefined();
      expect(pressed.content[0]?.text).toContain("did not say it opened");
      expect(pressed.content[0]?.text).toContain("This page could not be opened.");
    });
  });

  // Source: the captain's ask that an authorized program authorize other programs (FORK-696).
  it("lets a program press Merge once an admin gives it the consent, and not before", async () => {
    const h = setup(fakeCrewmate());
    seedTask(h.tasks, { id: "ship", title: "Ship it", status: "idle", worktreeDir: "/ship" });
    vi.spyOn(h.supervisor.facts, "taskDelivery").mockReturnValue("local-only");
    const id = h.supervisor.addFirstmateCard({
      requiredActions: [],
      taskId: "ship",
      title: "Settle",
      body: "<p>Pick the course to take.</p>",
      actions: [{ id: "go", label: "Merge", default: true, effect: SETTLE_MERGE }],
    });
    const { connector } = await connect(h, ["connector"]);
    const as = async (service: string, name: string, args: unknown) =>
      JSON.parse(await connector.handle(service, rpc(name, args))).result as {
        isError?: boolean;
        content: { text: string }[];
      };
    const choose = () =>
      as("scribe", "choose", { card: id, version: versionOf(h, id), button: "go" });

    await as("svc", "allow_program", { program: "scribe", add: ["read", "answer"] });
    expect((await choose()).content[0]?.text).toContain("merge grant");
    expect(h.tasks.get("ship")?.status).toBe("active");

    await as("svc", "allow_program", { program: "scribe", add: ["merge"] });
    const pressed = await choose();
    expect(pressed.isError, pressed.content[0]?.text).toBeUndefined();
    await vi.waitFor(() => expect(h.tasks.get("ship")?.status).toBe("done"));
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

    // The consent comes from the task's record, not the button, so the read must look there too.
    const read = await readOf(call, "card", { card: "card-step" });
    expect(read.actions[0].needs_grant).toEqual(["required_action"]);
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
