import { mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exportCardInputSchema } from "@shared/cardExport";
import type { CardAnswer } from "@shared/cards";
import { WORK_TOOL_REQUESTS } from "@shared/workTools";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { CardStore } from "../storage/cardStore";
import { openInMemoryDatabase } from "../storage/db";
import { cardExport, exportCardTo } from "./cardExport";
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
    meta: SECRETS.meta,
    model: SECRETS.model,
    place: SECRETS.place,
    body: `<p>Two layouts.</p><p>${SECRETS.path}</p>`.replace(SECRETS.path, "Drawn below."),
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

  it("names the sender in words for each author and shows no buttons for a note", () => {
    const note = (sender: "firstmate" | "crewmate" | "host") =>
      renderCardPage(
        buildExportedCard(
          { title: "Heads up", body: "<p>b</p>", author: sender, actions: [] },
          () => undefined,
        ),
        { style: "", fonts: "" },
      );
    expect(note("firstmate")).toContain("From the first mate");
    expect(note("host")).toContain("From Infinitary");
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
