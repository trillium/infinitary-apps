import { mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PastCard } from "@shared/cards";
import type { ChangeRecord } from "@shared/change";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { CardStore } from "../storage/cardStore";
import { openInMemoryDatabase } from "../storage/db";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { clientCopyAskedOfHome, clientCopyExport } from "./export";
import {
  buildClientCopy,
  type ClientCopySource,
  clientCopySchema,
  clientTaskSchema,
  inlinePictures,
} from "./projection";
import { renderClientCopy } from "./render";

/**
 * The client copy (docs/client-copy.md). The captain's ask: "a web site that
 * I can personally look at that is just [one project's] information, such
 * as the cards and choices and stuff, ... that I can potentially share with
 * the client". Its settled answers: every task of the project with a closed
 * card, no mark; the page carries labels, never the captain's own words.
 */

const SECRETS = {
  model: "claude-opus-secret-model",
  provider: "anthropic-secret-provider",
  account: "acct_secret_7d58",
  computer: "studio-secret-mac",
  path: "/Users/secret/worktrees/portage",
  thread: "thread-line-secret",
  report: "report-secret-text",
  otherProject: "OTHER-9",
  written: "the captain's own written-in words",
  anythingElse: "anything-else note to the crew",
};

function pastCard(over: Partial<PastCard> & { id: string }): PastCard {
  return {
    taskId: "t1",
    author: "crewmate",
    title: "Pick the booking form layout",
    meta: SECRETS.computer,
    model: SECRETS.model,
    body: "<p>Two layouts are drawn below.</p>",
    actions: [
      { id: "stacked", label: "Stacked form" },
      { id: "side", label: "Side by side" },
    ],
    ending: {
      how: "chose",
      at: Date.UTC(2026, 10, 3),
      actionId: "side",
      label: "Side by side",
      by: "captain",
    },
    answers: [],
    messages: [{ id: 1, who: "captain", text: SECRETS.thread, at: 1 }] as PastCard["messages"],
    ...over,
  } as PastCard;
}

function record(db: TaskService, id: string, title: string, repoId: string) {
  // Each never-list value lives in the real field a leak would read it from.
  return seedTask(db, {
    id,
    title,
    repoId,
    status: "running",
    outcome: SECRETS.report,
    worktreeDir: SECRETS.path,
    repoDir: SECRETS.path,
    accountId: SECRETS.account,
    deviceId: SECRETS.computer,
    model: { provider: SECRETS.provider, id: SECRETS.model },
  });
}

function sourceOf(tasks: TaskService, cards: Record<string, PastCard[]>, open: string[] = []) {
  return (extra: Partial<ClientCopySource> = {}): ClientCopySource => ({
    tasks: tasks.inProject("proj-portage"),
    timeline: (id) => tasks.timeline(id),
    changes: () => [],
    closedCards: (id) => cards[id] ?? [],
    hasOpenCard: (id) => open.includes(id),
    picture: () => undefined,
    ...extra,
  });
}

function service() {
  const db = openInMemoryDatabase();
  const tasks = new TaskService({ db, strict: true });
  tasks.projects.ensureForRepo({ id: "portage", name: "Portage Forward" });
  tasks.projects.ensureForRepo({ id: "other", name: "Other Client" });
  return { db, tasks };
}

describe("client copy projection", () => {
  it("writes only the allowed fields: the never-list values appear nowhere in the page", () => {
    const { tasks } = service();
    record(tasks, "t1", "Booking form", "portage");
    seedTask(tasks, { id: "o1", title: SECRETS.otherProject, repoId: "other", status: "running" });
    const closed = pastCard({
      id: "c1",
      answers: [
        {
          name: "layout",
          values: ["side"],
          labels: ["Side by side"],
          changed: true,
          written: SECRETS.written,
        },
        { name: "anything-else", values: [], changed: true, written: SECRETS.anythingElse },
      ],
    });
    const copy = buildClientCopy(
      sourceOf(tasks, { t1: [closed], o1: [pastCard({ id: "c2", taskId: "o1" })] })(),
    );
    const page = renderClientCopy(copy, { style: "" });
    for (const [name, value] of Object.entries(SECRETS)) {
      expect(page, name).not.toContain(value);
      expect(JSON.stringify(copy), name).not.toContain(value);
    }
    expect(copy.tasks.map((task) => task.title)).toEqual(["Booking form"]);
    expect(copy.tasks[0]?.cards[0]).toEqual({
      title: "Pick the booking form layout",
      body: "<p>Two layouts are drawn below.</p>",
      actions: [
        { label: "Stacked form", chosen: false },
        { label: "Side by side", chosen: true },
      ],
      answers: [{ picked: ["Side by side"] }],
      closedAt: Date.UTC(2026, 10, 3),
    });
  });

  it("refuses an object that carries a field the schema does not name", () => {
    const task = {
      title: "t",
      state: "finished",
      steps: [],
      cards: [],
      changes: [],
      model: SECRETS.model,
    };
    expect(clientTaskSchema.safeParse(task).success).toBe(false);
    expect(clientCopySchema.safeParse({ tasks: [], project: "Portage Forward" }).success).toBe(
      false,
    );
    const { model: _model, ...allowed } = task;
    expect(clientTaskSchema.safeParse(allowed).success).toBe(true);
  });

  it("admits only the crew's own cards, never one the host raised", () => {
    const { tasks } = service();
    record(tasks, "t1", "Booking form", "portage");
    const hostCard = pastCard({
      id: "h1",
      author: "host",
      title: "Approve a secret",
      body: SECRETS.account,
    });
    const ended = pastCard({ id: "e1", ending: { how: "author-withdrawal", at: 5 } });
    const copy = buildClientCopy(sourceOf(tasks, { t1: [hostCard, ended] })());
    expect(copy.tasks).toEqual([]);
    const both = buildClientCopy(sourceOf(tasks, { t1: [hostCard, pastCard({ id: "c1" })] })());
    expect(both.tasks[0]?.cards.map((card) => card.title)).toEqual([
      "Pick the booking form layout",
    ]);
    expect(JSON.stringify(both)).not.toContain(SECRETS.account);
  });

  it("passes a card body through as written, with no scrubbing", () => {
    const { tasks } = service();
    record(tasks, "t1", "Booking form", "portage");
    const body = "<p>Contact <b>jo@example.test</b> about /srv/portage</p>";
    const copy = buildClientCopy(sourceOf(tasks, { t1: [pastCard({ id: "c1", body })] })());
    expect(copy.tasks[0]?.cards[0]?.body).toBe(body);
  });

  it("derives a plain state, never the record's reason, and lists merged changes", () => {
    const { tasks } = service();
    record(tasks, "t1", "Booking form", "portage");
    const change = {
      handle: { number: 7, url: "https://github.com/octo/portage/pull/7" },
      versions: [],
      receipt: { outcome: "merged" },
    } as unknown as ChangeRecord;
    const open = {
      handle: { number: 8, url: "https://github.com/octo/portage/pull/8" },
      versions: [],
    } as unknown as ChangeRecord;
    const built = (waiting: boolean) =>
      buildClientCopy(
        sourceOf(
          tasks,
          { t1: [pastCard({ id: "c1" })] },
          waiting ? ["t1"] : [],
        )({
          changes: () => [change, open],
        }),
      ).tasks[0];
    expect(built(false)?.state).toBe("in-progress");
    expect(built(true)?.state).toBe("waiting");
    expect(built(false)?.changes).toEqual([
      { number: 7, url: "https://github.com/octo/portage/pull/7" },
    ]);
  });

  it("inlines the task's own pictures and empties every other app address", () => {
    const hex = "a".repeat(32);
    const body = `<img src="app-frame://images/t1-${hex}.png"><img src="app-frame://images/t2-${hex}.png"><audio src="app-frame://media/t1-${hex}.mp3"></audio>`;
    const png = Buffer.from([137, 80, 78, 71]);
    const got = inlinePictures(body, "t1", (task, file) =>
      task === "t1" && file === `t1-${hex}.png` ? png : undefined,
    );
    expect(got).toBe(
      `<img src="data:image/png;base64,${png.toString("base64")}"><img src=""><audio src=""></audio>`,
    );
  });
});

describe("client copy page", () => {
  const copy = clientCopySchema.parse({
    tasks: [
      {
        title: "Booking <form>",
        state: "waiting",
        steps: [{ label: "Draft", state: "done" }],
        cards: [
          {
            title: "Layout",
            body: '<p>Pick</p><script>fetch("https://evil.test")</script><img src="https://evil.test/x.png">',
            actions: [{ label: "Side", chosen: true }],
            answers: [],
            closedAt: Date.UTC(2026, 10, 3),
          },
        ],
        changes: [{ number: 7, url: "https://github.com/octo/portage/pull/7" }],
      },
    ],
  });

  it("is one file whose policy allows no network and whose card frames run no script", () => {
    const page = renderClientCopy(copy, { title: "Portage Forward", style: "body{}" });
    expect(page).toContain("<title>Portage Forward</title>");
    expect(page).toContain("Booking &lt;form&gt;");
    expect(page).toMatch(
      /Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-src about:; script-src 'sha256-[A-Za-z0-9+/=]+'"/,
    );
    const frame = /<iframe class="card-body" sandbox="([^"]*)"/.exec(page);
    expect(frame?.[1]).toBe("allow-same-origin allow-popups allow-popups-to-escape-sandbox");
    expect(page).toContain("default-src 'none'; img-src data:; style-src 'unsafe-inline'");
    expect(page).toContain('rel="noopener noreferrer"');
    expect(page).toContain("Chosen: Side");
  });

  it("names a change by its number as the project's host writes it, with no digit grouping", () => {
    const many = clientCopySchema.parse({
      tasks: [
        {
          title: "Booking",
          state: "finished",
          steps: [],
          cards: [],
          changes: [{ number: 1234, url: "https://github.com/octo/portage/pull/1234" }],
        },
      ],
    });
    const page = renderClientCopy(many, { style: "" });
    expect(page).toContain(">Change 1234</a>");
  });

  it("says nothing to show for an empty copy", () => {
    expect(renderClientCopy({ tasks: [] }, { style: "" })).toContain("Nothing to show yet.");
  });
});

describe("client copy export", () => {
  function exporter() {
    const { db, tasks } = service();
    const cards = new CardStore(db);
    const home = realpathSync(scratchDir("client-copy-"));
    const paths = { crewmatesDir: join(home, "crewmates") } as never;
    const run = clientCopyExport({ tasks, cards, paths, style: () => "body{}" });
    db.prepare(
      "INSERT INTO repos (id, path, name, added_at, setup_kind, delivery, autonomy, kind) VALUES ('mine', '/w', 'mine', 1, 'adopt', 'local-only', 0, 'personal')",
    ).run();
    return { db, tasks, cards, home, run };
  }

  function closeCard(
    cards: CardStore,
    id: string,
    taskId: string,
    author: "crewmate" | "firstmate" | "host",
    body = "<p>Body</p>",
  ) {
    cards.upsert({
      id,
      taskId,
      author,
      priority: 0,
      title: `Card ${id}`,
      meta: "m",
      body,
      actions: [{ id: "go", label: "Go ahead" }],
      status: "ready",
      createdAt: 1,
    });
    cards.resolve(id, "go");
  }

  it("writes the project's closed-card tasks, newest first, inlining a kept picture", async () => {
    const { tasks, cards, home, run } = exporter();
    record(tasks, "t1", "Booking form", "portage");
    record(tasks, "t2", "Itinerary page", "portage");
    seedTask(tasks, { id: "o1", title: "Other client task", repoId: "other", status: "running" });
    const hex = "b".repeat(32);
    mkdirSync(join(home, "crewmates", "t1", "cards"), { recursive: true });
    writeFileSync(
      join(home, "crewmates", "t1", "cards", `t1-${hex}.png`),
      Buffer.from([137, 80, 78, 71]),
    );
    closeCard(cards, "c1", "t1", "crewmate", `<img src="app-frame://images/t1-${hex}.png">`);
    closeCard(cards, "c2", "t2", "firstmate");
    closeCard(cards, "c3", "o1", "crewmate");
    closeCard(cards, "c4", "t2", "host");
    const answer = await run.export({
      project: "portage forward",
      out: "copy.html",
      cwd: home,
      title: "Portage Forward",
    });
    expect(answer.refused).toBeUndefined();
    expect(answer.data).toEqual({ file: join(home, "copy.html"), tasks: 2 });
    const page = readFileSync(join(home, "copy.html"), "utf8");
    expect(page).toContain("Booking form");
    expect(page).toContain("Itinerary page");
    expect(page).not.toContain("Other client task");
    expect(page).not.toContain("Card c4");
    expect(page).toContain("data:image/png;base64,iVBORw==");
    expect(page).not.toContain("app-frame:");
  });

  it("writes a page the home rendered into the folder of a shell on another computer", async () => {
    const { tasks, cards, run } = exporter();
    record(tasks, "t1", "Booking form", "portage");
    closeCard(cards, "c1", "t1", "crewmate");
    const there = realpathSync(scratchDir("client-copy-there-"));
    // The other computer holds no stores: it only asks the home for the page.
    const remote = clientCopyAskedOfHome(run);
    const answer = await remote.export({
      project: "Portage Forward",
      out: "copy.html",
      cwd: there,
    });
    expect(answer.data).toEqual({ file: join(there, "copy.html"), tasks: 1 });
    expect(readFileSync(join(there, "copy.html"), "utf8")).toContain("Booking form");
    const refused = await remote.export({ project: "Scratch", out: "copy.html", cwd: there });
    expect(refused.refused).toBe("refused");
  });

  it("refuses Scratch, the personal workspace, an unknown project and unsafe targets", async () => {
    const { tasks, home, run } = exporter();
    tasks.projects.ensureForRepo({ id: "mine", name: "Mine" });
    const refused = async (input: { project: string; out: string }) =>
      (await run.export({ ...input, cwd: home })).refused;
    expect(await refused({ project: "Scratch", out: "a.html" })).toBe("refused");
    expect(await refused({ project: "Mine", out: "a.html" })).toBe("refused");
    expect(await refused({ project: "Nowhere", out: "a.html" })).toBe("invalid");
    expect(await refused({ project: "Portage Forward", out: "a.txt" })).toBe("invalid");
    expect(await refused({ project: "Portage Forward", out: "../a.html" })).toBe("refused");
    symlinkSync(join(tmpdir()), join(home, "link"));
    expect(await refused({ project: "Portage Forward", out: "link/a.html" })).toBe("refused");
  });
});
