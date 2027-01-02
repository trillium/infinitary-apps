import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { Card } from "@shared/cards";
import { CONNECTOR_ABILITIES, PRESS_CARD_PREFIX } from "@shared/connector";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type BuiltToolLayer, buildToolLayer } from "../../../scripts/fork_tool-layer-build";
import { cardTableRecord } from "../../../tests/helpers/connectorRecord";
import {
  DEV_PROBE_EDITS,
  DEV_PROBE_HOME_WORDS,
  toolLayerCheckout,
} from "../../../tests/helpers/fork_toolLayerCheckout";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { throughNow } from "../askedFromTheCommand";
import { cardHolds, connectorCardGate } from "./cardGate";
import { Connector } from "./connector";
import {
  ASK_FILE,
  HOST_FILE,
  layerFile,
  STATUS_FILE,
  type ToolLayerAsk,
  type ToolLayerHost,
  type ToolLayerStatus,
  toolLayerDir,
} from "./fork_toolLayerFiles";
import { startToolLayerLoader, type ToolLayerLoader } from "./fork_toolLayerLoader";
import { TOOL_LAYER_SHARES } from "./fork_toolLayerShares";

/**
 * Reloading the connector's tools (docs/connector.md, "Reloading the
 * tools"), on a real connector, its record and the press's own gate: the
 * layers are built from a checkout by the real build, written where the
 * reload command writes them, and loaded from those files.
 *
 * The captain: "I want to be able to do this in developer mode rather than
 * in like production build mode over and over again", and "that shouldn't
 * have to cause the inner agents to even observe that anything has changed."
 */

// The build of one layer, measured at 1.9 s on the Mac; the cases after it read files.
vi.setConfig({ testTimeout: 10_000, hookTimeout: 60_000 });

/** A checkout whose tools gained `dev_probe` and whose `home` reads differently. */
let rebuilt: BuiltToolLayer;
/** Stands for that layer's code in a table of cases, which is read before the layer is built. */
const REBUILT = "the layer built from the checkout";
beforeAll(async () => {
  rebuilt = await buildToolLayer({
    root: toolLayerCheckout(DEV_PROBE_EDITS),
    shares: Object.keys(TOOL_LAYER_SHARES),
  });
});

type Listed = { name: string; description: string };

const rpc = (id: number, method: string, params: unknown = {}) =>
  JSON.stringify({ jsonrpc: "2.0", id, method, params });

const CARD = {
  id: "card-ship",
  title: "Ship it?",
  body: "<p>Pick one.</p>",
  offerId: "o1",
  lifecycleId: "l1",
  status: "ready",
  actions: [
    { id: "go", label: "Go" },
    { id: "merge", label: "Merge", effect: { kind: "merge", after: "close" } },
  ],
};

/** A card's picture, as the core answers one: a PNG of one pixel. */
const PICTURE =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

let dataDir: string;
let raised: string[];
let pressed: { action: string; through: string | undefined }[];
/** Holds the board's answer back until the test lets it go. */
let board: Promise<void>;

function open(): Connector {
  const record = cardTableRecord(() => [CARD]);
  const connector = new Connector({
    dataDir,
    host: { note: () => ({}), holds: (card) => cardHolds(record, card) },
    raiseCard: (card) => raised.push(card.id),
    withdrawCard: () => {},
  });
  connector.bind(async (channel, args) => {
    switch (channel) {
      case "inf:cards:list":
        return [CARD];
      case "inf:cards:act": {
        const [, action] = args as [string, string];
        const chosen = CARD.actions.find((one) => one.id === action);
        // The core's own gate, reading who asks from the running app as it does on a real press.
        connectorCardGate(record, CARD as Card, chosen as never, "chrome", undefined);
        pressed.push({ action, through: throughNow() });
        return {};
      }
      case "inf:cards:picture":
        return { contentType: "image/png", data: PICTURE };
      case "inf:tasks:board":
        await board;
        return { tasks: [] };
      default:
        throw new Error(`unstood channel ${channel}`);
    }
  });
  return connector;
}

async function allowed(connector: Connector, service: string, grants: string[]): Promise<void> {
  await connector.handle(service, rpc(1, "tools/list"));
  connector.allow(service, [
    { name: "abilities", values: [...CONNECTOR_ABILITIES], changed: true },
    { name: "grants", values: grants, changed: true },
  ]);
  // The connect card it answered is not what a case reads.
  raised = [];
}

async function listed(connector: Connector, service = "duet"): Promise<Listed[]> {
  return JSON.parse(await connector.handle(service, rpc(2, "tools/list"))).result.tools;
}

async function call(connector: Connector, service: string, name: string, args: unknown) {
  const out = JSON.parse(
    await connector.handle(service, rpc(3, "tools/call", { name, arguments: args })),
  );
  return out.result as { isError?: boolean; content: { text: string }[] };
}

/** The app's side over this test's data folder, once its folder is ready for an ask. */
async function loaderOf(
  connector: Connector,
  every: number | false = false,
): Promise<ToolLayerLoader> {
  const loader = startToolLayerLoader({
    dataDir,
    seat: {
      use: (layer) => connector.useToolLayer(layer),
      own: () => connector.useOwnTools(),
      names: () => connector.tools.tools.map((tool) => tool.name),
    },
    shares: TOOL_LAYER_SHARES,
    every,
  });
  await loader.check();
  return loader;
}

const statusNow = (): ToolLayerStatus =>
  JSON.parse(readFileSync(join(toolLayerDir(dataDir), STATUS_FILE), "utf8"));

/** Leaves an ask where the reload command leaves it, and has the app look. */
async function ask(loader: ToolLayerLoader, made: ToolLayerAsk): Promise<ToolLayerStatus> {
  writeFileSync(join(toolLayerDir(dataDir), ASK_FILE), JSON.stringify(made));
  await loader.check();
  return statusNow();
}

/** Hands the app a layer's code as the reload command does: the file, then the ask that names it. */
function hand(
  loader: ToolLayerLoader,
  code: string,
  more: { takes?: Record<string, string[]>; run?: string; cut?: boolean } = {},
): Promise<ToolLayerStatus> {
  const sha256 = createHash("sha256").update(code).digest("hex");
  const file = join(toolLayerDir(dataDir), layerFile(sha256));
  writeFileSync(file, code);
  if (more.cut) truncateSync(file, code.length - 100);
  return ask(loader, {
    id: randomUUID(),
    run: more.run ?? loader.run,
    file: layerFile(sha256),
    sha256,
    takes: more.takes ?? {},
  });
}

const handRebuilt = (loader: ToolLayerLoader) =>
  hand(loader, rebuilt.code, { takes: rebuilt.takes });

/** A layer written by hand around one tool, for what no checkout would build. */
const layerOf = (tools: string) => `
const { z } = require("inf-host:zod");
exports.served = () => true;
exports.ConnectorTools = class {
  constructor() { this.tools = ${tools}; }
  offered() { return true; }
  describe(tool) { return tool.description; }
  inputOf(tool) { return tool.input; }
};
`;

beforeEach(() => {
  dataDir = scratchDir("infinitary-tool-layer-");
  mkdirSync(join(dataDir, "connector"), { recursive: true });
  raised = [];
  pressed = [];
  board = Promise.resolve();
});

describe("a rebuilt tool layer handed to the running connector", () => {
  it("serves the new tool and the new words on the next call, and says what it loaded", async () => {
    const connector = open();
    await allowed(connector, "duet", []);
    const loader = await loaderOf(connector);
    const before = await listed(connector);
    expect(before.map((one) => one.name)).not.toContain("dev_probe");

    const status = await handRebuilt(loader);

    expect(status).toMatchObject({
      run: loader.run,
      state: "loaded",
      serving: rebuilt.sha256,
      added: ["dev_probe"],
      removed: [],
    });
    const after = await listed(connector);
    expect(after.map((one) => one.name).sort()).toEqual(
      [...before.map((one) => one.name), "dev_probe"].sort(),
    );
    expect(after.find((one) => one.name === "home")?.description).toBe(DEV_PROBE_HOME_WORDS);
    const answer = await call(connector, "duet", "dev_probe", { echo: "ahoy" });
    expect(JSON.parse(answer.content[0]?.text ?? "")).toEqual({ echoed: "ahoy" });
  });

  it("finds an ask by its own look, as the running app does, with nothing telling it one arrived", async () => {
    const connector = open();
    await allowed(connector, "duet", []);
    const loader = await loaderOf(connector, 20);
    try {
      const dir = toolLayerDir(dataDir);
      writeFileSync(join(dir, rebuilt.file), rebuilt.code);
      const made: ToolLayerAsk = {
        id: "ask-by-look",
        run: loader.run,
        file: rebuilt.file,
        sha256: rebuilt.sha256,
        takes: rebuilt.takes,
      };
      writeFileSync(join(dir, `${ASK_FILE}.partial`), JSON.stringify(made));
      renameSync(join(dir, `${ASK_FILE}.partial`), join(dir, ASK_FILE));

      await expect.poll(() => statusNow().ask).toBe("ask-by-look");
      expect(statusNow().state).toBe("loaded");
      expect((await listed(connector)).map((one) => one.name)).toContain("dev_probe");
    } finally {
      loader.stop();
    }
  });

  it("lets a call that was waiting finish on the tools it started on", async () => {
    const connector = open();
    await allowed(connector, "duet", []);
    const loader = await loaderOf(connector);
    let release = () => {};
    board = new Promise((done) => {
      release = done;
    });
    const waiting = call(connector, "duet", "home", {});

    expect((await handRebuilt(loader)).state).toBe("loaded");
    const next = await call(connector, "duet", "dev_probe", { echo: "meanwhile" });
    expect(JSON.parse(next.content[0]?.text ?? "")).toEqual({ echoed: "meanwhile" });

    release();
    const answer = await waiting;
    expect(answer.isError).toBeUndefined();
    expect(JSON.parse(answer.content[0]?.text ?? "")).toMatchObject({ open_cards: 1 });
  });

  it("refuses a press the program holds no consent for in the same words as before, and raises its card", async () => {
    const connector = open();
    await allowed(connector, "duet", []);
    const loader = await loaderOf(connector);
    const press = () =>
      call(connector, "duet", "choose", { card: "card-ship", version: "o1/l1", button: "merge" });
    const before = await press();
    expect(before.isError).toBe(true);
    expect(raised).toEqual([`${PRESS_CARD_PREFIX}duet`]);
    raised = [];

    await handRebuilt(loader);
    const after = await press();

    expect(after).toEqual(before);
    expect(raised).toEqual([`${PRESS_CARD_PREFIX}duet`]);
    expect(pressed).toEqual([]);
  });

  it("records a press the program does hold the consent for as that program's", async () => {
    const connector = open();
    await allowed(connector, "admin", ["merge"]);
    await handRebuilt(await loaderOf(connector));

    const answer = await call(connector, "admin", "choose", {
      card: "card-ship",
      version: "o1/l1",
      button: "merge",
    });

    expect(answer.isError).toBeUndefined();
    expect(pressed).toEqual([{ action: "merge", through: "connector:admin" }]);
  });

  // The ask behind card_media's images: a card's picture reaches the program as one it can show.
  it("still answers a card's picture as an image", async () => {
    const connector = open();
    await allowed(connector, "duet", []);
    const loader = await loaderOf(connector);
    expect((await handRebuilt(loader)).state).toBe("loaded");

    const answer = await call(connector, "duet", "card_media", {
      kind: "picture",
      id: "card-ship-diagram",
    });

    expect(answer.content).toEqual([{ type: "image", data: PICTURE, mimeType: "image/png" }]);
  });

  it("still refuses a tool of an ability the captain did not tick", async () => {
    const connector = open();
    await connector.handle("reader", rpc(1, "tools/list"));
    connector.allow("reader", [
      { name: "abilities", values: ["notes"], changed: true },
      { name: "grants", values: [], changed: true },
    ]);
    await handRebuilt(await loaderOf(connector));

    expect((await listed(connector, "reader")).map((one) => one.name)).toEqual(["note"]);
    const answer = await call(connector, "reader", "dev_probe", { echo: "no" });
    expect(answer.isError).toBe(true);
    expect(answer.content[0]?.text).toContain("was not allowed to read");
  });
});

describe("a layer the connector cannot serve", () => {
  async function serving() {
    const connector = open();
    await allowed(connector, "duet", []);
    const loader = await loaderOf(connector);
    return { connector, loader, before: await listed(connector) };
  }

  type Handed = { takes?: Record<string, string[]>; run?: string; cut?: boolean };
  const REFUSED: { what: string; code: string; more?: Handed; why: RegExp }[] = [
    {
      what: "throws while it loads",
      code: 'throw new Error("boom at load");',
      why: /boom at load/,
    },
    {
      what: "asks the app for a module it does not share",
      code: 'require("inf-host:src/core/orchestrator/reviewCard.ts");',
      why: /shares no src\/core\/orchestrator\/reviewCard\.ts with its tools/,
    },
    {
      what: "reads a name the app's module lacks",
      code: layerOf("[]"),
      more: { takes: { "src/shared/connector.ts": ["CONNECTOR_ABILITIES", "NEWER_NAME"] } },
      why: /src\/shared\/connector\.ts in the running app has no NEWER_NAME/,
    },
    {
      what: "exports no tools",
      code: "exports.nothing = true;",
      why: /exports no ConnectorTools class/,
    },
    { what: "lists no tool", code: layerOf("[]"), why: /lists no tools/ },
    {
      what: "lists one name twice",
      code: layerOf(
        '[{ name: "home", ability: "read", description: "a", input: z.object({}) }, { name: "home", ability: "read", description: "b", input: z.object({}) }]',
      ),
      why: /lists home twice/,
    },
    {
      what: "holds a tool whose input cannot be listed",
      code: layerOf('[{ name: "when", ability: "read", description: "a", input: z.date() }]'),
      why: /The layer's when cannot be listed/,
    },
    {
      what: "was cut short on the way",
      code: REBUILT,
      more: { cut: true },
      why: /cut short or changed/,
    },
    {
      what: "was made for another run of the app",
      code: REBUILT,
      more: { run: "an-earlier-run" },
      why: /another run of the app/,
    },
  ];

  it.each(REFUSED)(
    "refuses one that $what, and goes on serving what it served",
    async ({ code, more, why }) => {
      const { connector, loader, before } = await serving();

      const status = await hand(
        loader,
        code === REBUILT ? rebuilt.code : code,
        code === REBUILT ? { takes: rebuilt.takes, ...more } : more,
      );

      expect(status.state).toBe("refused");
      expect(status.why).toMatch(why);
      expect(status).toMatchObject({ serving: "own", added: [], removed: [] });
      expect(await listed(connector)).toEqual(before);
      const answer = await call(connector, "duet", "home", {});
      expect(answer.isError).toBeUndefined();
    },
  );

  it("keeps a loaded layer serving when the next one is refused", async () => {
    const { connector, loader } = await serving();
    await handRebuilt(loader);

    const status = await hand(loader, 'throw new Error("boom at load");');

    expect(status).toMatchObject({ state: "refused", serving: rebuilt.sha256 });
    expect((await listed(connector)).map((one) => one.name)).toContain("dev_probe");
  });

  it("answers an ask it cannot read as one, so the command is not left waiting", async () => {
    const { connector, loader, before } = await serving();
    writeFileSync(join(toolLayerDir(dataDir), ASK_FILE), JSON.stringify({ id: "ask-7", run: 3 }));
    await loader.check();

    expect(statusNow()).toMatchObject({ ask: "ask-7", state: "refused", serving: "own" });
    expect(statusNow().why).toContain("ask.json is not an ask");
    expect(await listed(connector)).toEqual(before);
  });
});

describe("going back to the build's own tools", () => {
  it("takes the off ask with no restart", async () => {
    const connector = open();
    await allowed(connector, "duet", []);
    const loader = await loaderOf(connector);
    const before = await listed(connector);
    await handRebuilt(loader);

    const status = await ask(loader, { id: randomUUID(), run: loader.run, off: true });

    expect(status).toMatchObject({ state: "own", serving: "own", removed: ["dev_probe"] });
    expect(await listed(connector)).toEqual(before);
  });

  it("starts each run on its own tools, clear of what an earlier run was handed", async () => {
    const first = open();
    await allowed(first, "duet", []);
    const earlier = await loaderOf(first);
    await handRebuilt(earlier);
    const dir = toolLayerDir(dataDir);
    expect(readdirSync(dir)).toContain(rebuilt.file);

    const second = open();
    const later = await loaderOf(second);

    const host: ToolLayerHost = JSON.parse(readFileSync(join(dir, HOST_FILE), "utf8"));
    expect(host).toMatchObject({ run: later.run, pid: process.pid });
    expect(host.run).not.toBe(earlier.run);
    expect(host.shares).toEqual(Object.keys(TOOL_LAYER_SHARES).sort());
    expect(existsSync(join(dir, ASK_FILE))).toBe(false);
    expect(readdirSync(dir)).not.toContain(rebuilt.file);
    expect(statusNow()).toMatchObject({ run: later.run, state: "own", serving: "own" });
    expect((await listed(second)).map((one) => one.name)).not.toContain("dev_probe");
  });
});
