import {
  mkdirSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exportCardInputSchema } from "@shared/cardExport";
import type { CardAnswer } from "@shared/cards";
import { WORK_TOOL_REQUESTS } from "@shared/workTools";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { createExportCardTool, EXPORT_CARD_TOOL } from "../pi/cardTool";
import { piToolOf } from "../pi/toolSpec";
import { bindTool } from "../session/tools";
import { plainSettingsChannels } from "../settingsChannels";
import { CardStore } from "../storage/cardStore";
import { openInMemoryDatabase } from "../storage/db";
import { SettingsStore } from "../storage/settingsStore";
import { cardExport, exportCardTo, startHomeCardExport } from "./cardExport";
import { buildExportedCard, exportedCardSchema, renderCardPage } from "./cardPage";

/**
 * Exporting one card as a page (docs/card-export.md). The ask: one card,
 * open or closed, as one self-contained page: its title and sender, its body
 * in a frame that runs nothing, its pictures inlined, its buttons as labels
 * with the default marked and a line to answer in Infinitary; never the
 * thread, the captain's typed answers, paths, models or accounts.
 */

const SECRETS = {
  model: "claude-opus-secret-model",
  place: "on studio-secret-mac",
  meta: "meta-secret-line",
  thread: "thread-line-secret",
  written: "the captain's own written-in words",
  path: "/Users/secret/worktrees/portage",
  account: "work-account@secret.example",
  file: "/Users/secret/evidence/proof-secret.txt",
  step: "/Users/secret/bin/secret-step",
};

const STYLE = ':root{--bg-0:#05070d}\n[data-theme="light"]{--bg-0:#eef1f7}';

const FONT = "@font-face{font-family:Test;src:url(data:font/woff2;base64,AAAA)}";

function setup() {
  const db = openInMemoryDatabase();
  const cards = new CardStore(db);
  const home = realpathSync(scratchDir("card-export-"));
  const paths = { crewmatesDir: join(home, "crewmates") } as never;
  const page = cardExport({ cards, paths, style: () => STYLE, fonts: () => FONT });
  return { cards, home, page };
}

function put(
  cards: CardStore,
  id: string,
  over: Partial<Parameters<CardStore["upsert"]>[0]> = {},
): void {
  cards.upsert({
    id,
    taskId: "t1",
    author: "crewmate",
    priority: 0,
    title: `Pick the layout for ${id}`,
    meta: `${SECRETS.meta} ${SECRETS.path} ${SECRETS.account}`,
    model: SECRETS.model,
    place: SECRETS.place,
    files: [
      {
        id: "f1",
        name: "proof.txt",
        bytes: 10,
        sha256: "a".repeat(64),
        path: SECRETS.file,
      },
    ],
    requiredActions: [
      {
        id: "run-it",
        target: "this-mac",
        title: "Run the step",
        consequence: "It changes things.",
        instructions: [SECRETS.step],
        criterion: "It ran.",
        prerequisites: [],
        completion: { kind: "manual", label: "Done" },
      },
    ],
    body: "<p>Two layouts.</p><p>Drawn below.</p>",
    actions: [
      { id: "stacked", label: "Stacked form" },
      { id: "side", label: "Side by side", default: true },
    ],
    status: "ready",
    createdAt: 1,
    ...over,
  });
}

describe("one card's page", () => {
  it("holds the card's words and nothing the never-list names, open or closed", () => {
    const { cards, page } = setup();
    put(cards, "open");
    put(cards, "closed");
    cards.appendMessage({ cardId: "closed", who: "captain", text: SECRETS.thread });
    const answers: CardAnswer[] = [
      {
        name: "layout",
        values: ["side"],
        labels: ["Side by side"],
        changed: true,
        written: SECRETS.written,
      },
    ];
    cards.resolve("closed", "side", answers);
    for (const id of ["open", "closed"]) {
      const made = page.page({ cardId: id });
      expect(made.refused).toBeUndefined();
      const html = made.html ?? "";
      for (const [name, value] of Object.entries(SECRETS)) expect(html, name).not.toContain(value);
      expect(html).toContain(`<title>Pick the layout for ${id}</title>`);
      expect(html).toContain("From a crewmate");
      expect(html).toContain("Drawn below.");
      expect(html).toContain("Stacked form");
      // Only the card's own default is marked, with the catalog's word.
      expect(html).toContain(
        '<li data-default>Side by side <span class="tag">Suggested</span></li>',
      );
      expect(html.match(/data-default/g)).toHaveLength(2);
      expect(html).toContain("To answer, open this card in Infinitary.");
    }
  });

  it("refuses an exported object that carries a field the schema does not name", () => {
    const base = { title: "T", sender: "crewmate", body: "<p>b</p>", actions: [] };
    expect(exportedCardSchema.safeParse(base).success).toBe(true);
    for (const extra of ["thread", "model", "answers", "path", "account"])
      expect(exportedCardSchema.safeParse({ ...base, [extra]: "x" }).success, extra).toBe(false);
    expect(exportedCardSchema.safeParse({ ...base, sender: "captain" }).success).toBe(false);
  });

  it("refuses a card the host raised, whose body may hold paths, accounts and call inputs", () => {
    const { cards, page } = setup();
    put(cards, "approval", {
      author: "host",
      body: `<p>Allow ${SECRETS.account} to run ${SECRETS.path}?</p>`,
    });
    cards.resolve("approval", "side");
    for (const id of ["approval"]) {
      const made = page.page({ cardId: id });
      expect(made.html).toBeUndefined();
      expect(made.refused).toBe("refused");
      expect(made.text).toBe("Only a card the first mate or a crewmate wrote can be exported.");
    }
  });

  it("draws a stored diagram as it was stored", () => {
    const { cards, page } = setup();
    const drawing = '<svg viewBox="0 0 10 10"><rect width="4" height="4"/></svg>';
    put(cards, "flow", { body: `<figure aria-label="Flow">${drawing}</figure>` });
    const html = page.page({ cardId: "flow" }).html ?? "";
    const frame = /srcdoc="([^"]*)"/.exec(html)?.[1] ?? "";
    const body = frame.replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">");
    expect(body).toContain(drawing);
  });

  it("names the sender in words for each author and shows no buttons for a note", () => {
    const note = (sender: "firstmate" | "crewmate") =>
      renderCardPage(
        buildExportedCard(
          { title: "Heads up", body: "<p>b</p>", author: sender, actions: [] },
          () => undefined,
        ),
        { style: "", fonts: "" },
      );
    expect(note("firstmate")).toContain("From the first mate");
    expect(note("crewmate")).not.toContain("open this card in Infinitary");
  });

  it("inlines the task's own pictures as data and empties every other app address", () => {
    const { cards, home, page } = setup();
    const hex = "b".repeat(32);
    mkdirSync(join(home, "crewmates", "t1", "cards"), { recursive: true });
    writeFileSync(
      join(home, "crewmates", "t1", "cards", `t1-${hex}.png`),
      Buffer.from([137, 80, 78, 71]),
    );
    put(cards, "pic", {
      body: `<img src="app-frame://images/t1-${hex}.png"><img src="app-frame://images/t2-${hex}.png"><video src="app-frame://media/t1-${hex}.mp4"></video>`,
    });
    const html = page.page({ cardId: "pic" }).html ?? "";
    expect(html).toContain("data:image/png;base64,iVBORw==");
    expect(html).not.toContain("app-frame:");
  });

  it("loads nothing: a policy of data and inline style, a frame with no script permission", () => {
    const { cards, page } = setup();
    put(cards, "policy", {
      body: '<p>Pick</p><script>fetch("https://evil.test")</script><img src="https://evil.test/x.png">',
    });
    const html = page.page({ cardId: "policy" }).html ?? "";
    expect(html).toMatch(
      /Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-src about:; script-src 'sha256-[A-Za-z0-9+/=]+'"/,
    );
    const frame = /<iframe class="card-body" sandbox="([^"]*)"/.exec(html);
    expect(frame?.[1]).toBe("allow-same-origin allow-popups allow-popups-to-escape-sandbox");
    expect(html).toContain(
      "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'",
    );
    expect(html).toContain(FONT);
    // The only address the page names is its own data.
    expect(html).not.toMatch(/url\((?!data:)/);
  });

  it("refuses a card that is not there, naming its id", () => {
    const { page } = setup();
    expect(page.page({ cardId: "card-none" })).toEqual({
      text: "No card has the id card-none.",
      refused: "invalid",
    });
  });
});

describe("writing the page where the agent's folder is", () => {
  const ask = (html = "<p>page</p>") => ({ html });

  it("writes inside the folder and answers what it wrote", async () => {
    const home = realpathSync(scratchDir("card-export-write-"));
    const said = await exportCardTo(() => ask(), { cardId: "c1", out: "card.html" }, home);
    expect(said).toBe(`Wrote card c1 as one page to ${join(home, "card.html")}.`);
    expect(readFileSync(join(home, "card.html"), "utf8")).toBe("<p>page</p>");
  });

  it("refuses with the client copy's refusals, asking the home only after the target holds", async () => {
    const home = realpathSync(scratchDir("card-export-refuse-"));
    symlinkSync(tmpdir(), join(home, "link"));
    mkdirSync(join(home, "dir.html"));
    let asked = 0;
    const counted = () => {
      asked += 1;
      return ask();
    };
    const refused = (out: string) =>
      exportCardTo(counted, { cardId: "c1", out }, home).catch((error: Error) => error.message);
    expect(await refused("a.txt")).toBe("Name an .html file with --out.");
    expect(await refused("../a.html")).toBe("Write the copy inside the folder your shell is in.");
    expect(await refused("link/a.html")).toBe("Write the copy inside the folder your shell is in.");
    expect(await refused("none/a.html")).toBe("The folder of --out does not exist.");
    expect(await refused("dir.html")).toBe("--out names something that is not a plain file.");
    expect(asked).toBe(0);
    await expect(
      exportCardTo(
        () => ({ text: "No card has the id c9.", refused: "invalid" }),
        { cardId: "c9", out: "a.html" },
        home,
      ),
    ).rejects.toThrow("No card has the id c9.");
  });
});

describe("the work request for a computer that runs work", () => {
  it("carries the card's id and never the file's path", () => {
    const request = WORK_TOOL_REQUESTS["inf:work:export-card"].request;
    const [wire] = request.parse([
      { task: "t1", callId: "x", input: { cardId: "c1", out: "/Users/secret/a.html" } },
    ]);
    expect(wire.input).toEqual({ cardId: "c1" });
    expect(exportCardInputSchema.safeParse({ cardId: "" }).success).toBe(false);
  });
});

describe("the Settings switch", () => {
  // The switch is the home's own setting, changed through the channel every window and the first
  // mate's action send, so turning it off from any computer refuses every export at the home.
  it("refuses every card once the home's setting is turned off, and exports again when it is turned on", () => {
    const db = openInMemoryDatabase();
    const cards = new CardStore(db);
    put(cards, "c1");
    const settings = new SettingsStore(db);
    const channels = plainSettingsChannels({ settings } as unknown as Parameters<
      typeof plainSettingsChannels
    >[0]);
    let wired: { page(input: { cardId: string }): { html?: string; text?: string } } | undefined;
    startHomeCardExport({
      cardStore: cards,
      paths: { firstmateHomeDir: scratchDir("card-export-home-") } as never,
      settings,
      host: { clientCopyStyle: () => STYLE, clientCopyFonts: () => FONT },
      supervisor: {
        hostOps: {
          setCardExport: (made) => {
            wired = made;
          },
        },
      },
    });
    expect(channels["inf:settings:card-export:get"]()).toBe(true);
    expect(wired?.page({ cardId: "c1" }).html).toContain("<h1>");
    expect(channels["inf:settings:card-export:set"](false)).toBe(false);
    const refused = wired?.page({ cardId: "c1" });
    expect(refused?.html).toBeUndefined();
    expect(refused?.text).toContain("turned off in Settings");
    channels["inf:settings:card-export:set"](true);
    expect(wired?.page({ cardId: "c1" }).html).toContain("<h1>");
  });
});

describe("the words served to an agent", () => {
  // Goal: help and served words name no display product or setup.
  it("name no display product or setup, in the description or any parameter", () => {
    const served = JSON.stringify(
      [
        bindTool(EXPORT_CARD_TOOL, { onExportCard: () => ({}), cwd: "/work" }),
        createExportCardTool(() => ({}), "/work"),
      ].map((tool) => {
        const spec = piToolOf(tool) as unknown as { description: string; parameters: unknown };
        return [spec.description, spec.parameters];
      }),
    );
    expect(served).toContain("self-contained");
    expect(served).not.toMatch(
      /sidecar|ipad|iphone|android|phone|tablet|panel|electron|tailscale|mac mini/i,
    );
  });
});

describe("the folder the tool writes inside", () => {
  const run = async (
    params: Record<string, string>,
    cwd: string,
    form: "crewmate" | "firstmate" = "crewmate",
  ) => {
    const onExport = () => ({ html: "<p>page</p>" });
    const tool = piToolOf(
      form === "firstmate"
        ? createExportCardTool(onExport, cwd)
        : bindTool(EXPORT_CARD_TOOL, { onExportCard: onExport, cwd }),
    ) as unknown as {
      execute(id: string, params: unknown): Promise<{ content: { text: string }[] }>;
    };
    return tool.execute("call", params);
  };

  it("bounds the file by the shell's folder when the command names it, wherever the working copy is", async () => {
    const working = realpathSync(scratchDir("card-export-working-"));
    const shell = realpathSync(scratchDir("card-export-shell-"));
    const done = await run(
      { card_id: "c1", out: join(shell, "page.html"), folder: shell },
      working,
    );
    expect(done.content[0]?.text).toBe(`Wrote card c1 as one page to ${join(shell, "page.html")}.`);
    expect(readFileSync(join(shell, "page.html"), "utf8")).toBe("<p>page</p>");
  });

  it("keeps the first mate's pages inside its own folder, whatever folder a call names", async () => {
    const own = realpathSync(scratchDir("card-export-firstmate-"));
    const elsewhere = realpathSync(scratchDir("card-export-elsewhere-"));
    await expect(
      run(
        { card_id: "c1", out: join(elsewhere, "page.html"), folder: elsewhere },
        own,
        "firstmate",
      ),
    ).rejects.toThrow("Write the copy inside your working folder.");
    expect(() => readFileSync(join(elsewhere, "page.html"))).toThrow();
    const done = await run({ card_id: "c1", out: join(own, "page.html") }, own, "firstmate");
    expect(done.content[0]?.text).toContain(join(own, "page.html"));
  });

  it("refuses a file outside the working folder when no shell is named, in words that name that folder", async () => {
    const working = realpathSync(scratchDir("card-export-working-"));
    const elsewhere = realpathSync(scratchDir("card-export-elsewhere-"));
    await expect(
      run({ card_id: "c1", out: join(elsewhere, "page.html") }, working),
    ).rejects.toThrow("Write the copy inside your working folder.");
  });

  it("writes through a link swapped in while the home was asked, never outside the folder", async () => {
    const shell = realpathSync(scratchDir("card-export-swap-"));
    const outside = realpathSync(scratchDir("card-export-outside-"));
    mkdirSync(join(shell, "swapped"));
    const slow = async () => {
      rmdirSync(join(shell, "swapped"));
      symlinkSync(outside, join(shell, "swapped"));
      return { html: "<p>page</p>" };
    };
    await expect(
      exportCardTo(slow, { cardId: "c1", out: join(shell, "swapped", "page.html") }, shell),
    ).rejects.toThrow();
    expect(() => readFileSync(join(outside, "page.html"))).toThrow();
  });
});
