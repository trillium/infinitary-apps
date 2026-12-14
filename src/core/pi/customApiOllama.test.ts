import { readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { AccountVault } from "./accountVault";
import { input, vault, vaults } from "./customApiAccountsFixture";
import { ollamaFetch } from "./customApiOllama";
import { CustomApiError } from "./customApiPolicy";
import { createCustomApiTransport } from "./customApiTransport";

// FORK-471's ollama-native-window part: a custom connection whose server
// answers as Ollama prepares the app's 64K context alias and talks native
// chat with truncate:false and shift:false, so an oversized prompt fails
// instead of being cut. The server below speaks Ollama's native API for real.

const servers: Server[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

const MODEL = "qwen3:8b";
const CHECK = "FIRSTMATE_CUSTOM_API_OK";

type Options = {
  version?: string;
  trained?: number;
  /** The largest window Ollama keeps wholly in graphics memory. */
  fits?: number;
  /** The app's alias already exists in Ollama with another window. */
  conflict?: boolean;
  /** Ollama reports no trained window for the model. */
  bare?: boolean;
  /** Native chat ends its answers on the length limit. */
  length?: boolean;
  /** Native chat answers 400 with this error to a conversation. */
  chatError?: string;
  /** The server is not Ollama: the native version route is missing. */
  plain?: boolean;
};

async function ollama(options: Options = {}) {
  const requests: { method: string; path: string; body: Record<string, unknown> }[] = [];
  const aliases = new Map<string, number>();
  let loaded: { name: string; context_length: number; size: number; size_vram: number } | undefined;
  let chatError = options.chatError;
  const base = {
    modelfile: "FROM /models/sha256-original\nPARAMETER temperature 0.7",
    parameters: "temperature 0.7\nnum_ctx 4096",
    model_info: options.bare
      ? {}
      : {
          "general.architecture": "qwen3",
          "qwen3.context_length": options.trained ?? 40960 * 4,
        },
    capabilities: ["tools", "thinking"],
  };
  const listener = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const path = req.url ?? "";
    requests.push({ method: req.method ?? "", path, body });
    const json = (value: unknown, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    };
    if (path === "/v1/models") return json({ data: [{ id: MODEL }] });
    if (path === "/api/version")
      return options.plain
        ? json({ error: "not found" }, 404)
        : json({ version: options.version ?? "0.34.2" });
    if (path === "/api/tags")
      return json({
        models: [
          { name: MODEL, digest: "digest-1" },
          ...[...aliases.keys()].map((name) => ({ name, digest: "alias-digest" })),
        ],
      });
    if (path === "/api/show") {
      if (body.model === MODEL) return json(base);
      // The alias is already there, set up with another window by someone else.
      if (options.conflict) return json({ ...base, parameters: "num_ctx 4096\ntemperature 0.7" });
      const window = aliases.get(String(body.model));
      return window === undefined
        ? json({ error: "model not found" }, 404)
        : json({
            ...base,
            parameters: `num_ctx ${window}\ntemperature 0.7`,
          });
    }
    if (path === "/api/create") {
      aliases.set(String(body.model), (body.parameters as { num_ctx: number }).num_ctx);
      return json({ status: "success" });
    }
    if (path === "/api/delete") {
      aliases.delete(String(body.model));
      return json({ status: "success" });
    }
    if (path === "/api/ps") return json({ models: loaded ? [loaded] : [] });
    if (path === "/api/chat") {
      const messages = body.messages as { role: string; images?: string[] }[];
      const window = aliases.get(String(body.model)) ?? 0;
      if (messages.length === 0) {
        loaded =
          body.keep_alive === 0
            ? undefined
            : {
                name: String(body.model),
                context_length: window,
                size: 100,
                size_vram: window <= (options.fits ?? 65536) ? 100 : 40,
              };
        return json({ done: true });
      }
      if (chatError) return json({ error: chatError }, 400);
      res.writeHead(200, { "Content-Type": "application/x-ndjson" });
      const answered = messages.some((message) => message.role === "tool");
      const pictured = messages.some((message) => message.images?.length);
      const line = (value: unknown) => res.write(`${JSON.stringify(value)}\n`);
      if (answered || pictured || !body.tools) {
        line({
          message: { role: "assistant", content: pictured ? "47" : answered ? CHECK : "Hello." },
          done: false,
        });
      } else {
        line({
          message: {
            role: "assistant",
            content: "",
            tool_calls: [{ function: { name: "firstmate_echo", arguments: { text: CHECK } } }],
          },
          done: false,
        });
      }
      line({
        done: true,
        done_reason: options.length ? "length" : "stop",
        prompt_eval_count: 40,
        eval_count: 6,
      });
      return res.end();
    }
    return json({ error: "unexpected" }, 500);
  });
  await new Promise<void>((resolve) => listener.listen(0, "127.0.0.1", resolve));
  servers.push(listener);
  const address = listener.address();
  if (!address || typeof address === "string") throw new Error("Missing server address");
  return {
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    port: address.port,
    requests,
    aliases,
    failChats: (error: string) => {
      chatError = error;
    },
    at: (path: string) => requests.filter((request) => request.path === path),
  };
}

const { mode: _mode, ...form } = input("http://placeholder/v1");
const connect = (baseUrl: string) => ({
  ...form,
  baseUrl,
  approvedDestination: baseUrl,
  key: "",
  noKey: true,
  models: [{ id: MODEL, context: 0, output: 0 }],
});

it("prepares the 64K alias on Save, takes the line's sizes from it, and sends every turn to native chat that refuses to cut", async () => {
  const api = await ollama();
  const world = vault();
  const connected = await world.vault.customConnect(connect(api.baseUrl));
  expect(connected.failure).toBeUndefined();
  expect(connected.view?.ollama).toBe(true);

  const checked = await world.vault.customCheck(connected.view?.draftId ?? "", MODEL);
  // A trained window of 163,840 tokens: the alias is the smaller of that and 65,536.
  expect(checked.models[0]).toMatchObject({
    id: MODEL,
    checked: true,
    context: 65_536,
    output: 8_192,
  });
  const create = api.at("/api/create");
  expect(create).toHaveLength(1);
  expect(create[0]?.body).toMatchObject({ from: MODEL, parameters: { num_ctx: 65_536 } });
  const alias = String(create[0]?.body.model);
  expect(alias).not.toBe(MODEL);

  const account = await world.vault.customSave(connected.view?.draftId ?? "", false);
  const runtime = await world.vault.runtimeFor(account.id);
  const model = runtime.getModel(account.providerId, MODEL);
  if (!model) throw new Error("Checked model is missing");
  const reply = await runtime.completeSimple(model, {
    messages: [{ role: "user", content: "Say hello.", timestamp: Date.now() }],
  });
  expect(reply.stopReason).toBe("stop");
  // Native chat reports no cache counter: it is unknown, and a reply is never priced as free.
  expect(reply.usage.input).toBe(40);
  expect(Number.isNaN(reply.usage.cacheRead)).toBe(true);

  const chats = api.at("/api/chat").filter((request) => (request.body.messages as []).length > 0);
  expect(chats.length).toBeGreaterThanOrEqual(3);
  for (const chat of chats) {
    expect(chat.body).toMatchObject({
      model: alias,
      truncate: false,
      shift: false,
      options: { num_ctx: 65_536 },
    });
  }
  // Nothing went to Ollama's /v1 route, which ignores the window and truncation controls.
  expect(api.requests.some((request) => request.path === "/v1/chat/completions")).toBe(false);
});

it("fails a prompt the server will not hold, visibly, instead of cutting it", async () => {
  const api = await ollama();
  const world = vault();
  const connected = await world.vault.customConnect(connect(api.baseUrl));
  await world.vault.customCheck(connected.view?.draftId ?? "", MODEL);
  const account = await world.vault.customSave(connected.view?.draftId ?? "", false);
  const runtime = await world.vault.runtimeFor(account.id);
  const model = runtime.getModel(account.providerId, MODEL);
  if (!model) throw new Error("Checked model is missing");
  // The server's own answer to a conversation past the window, which truncate:false makes it give.
  api.failChats(
    "the prompt is longer than the context length currently available to the model; shorten the prompt, adjust the context length in settings, or use a model with a longer context length",
  );
  const reply = await runtime.completeSimple(model, {
    messages: [{ role: "user", content: "A very long conversation.", timestamp: Date.now() }],
  });
  expect(reply.stopReason).toBe("error");
  expect(reply.errorMessage).toBe(new CustomApiError("context-limit").message);
});

it("reports a native reply that ends on its length limit as a length stop, not a failure", async () => {
  const api = await ollama({ length: true });
  const world = vault();
  const connected = await world.vault.customConnect(connect(api.baseUrl));
  await world.vault.customCheck(connected.view?.draftId ?? "", MODEL);
  const account = await world.vault.customSave(connected.view?.draftId ?? "", false);
  const runtime = await world.vault.runtimeFor(account.id);
  const model = runtime.getModel(account.providerId, MODEL);
  if (!model) throw new Error("Checked model is missing");
  const reply = await runtime.completeSimple(model, {
    messages: [{ role: "user", content: "Write a very long essay.", timestamp: Date.now() }],
  });
  expect(reply.stopReason).toBe("length");
});

it("refuses an Ollama older than 0.34.2 on Save, before it prepares anything", async () => {
  const api = await ollama({ version: "0.34.1" });
  const world = vault();
  const connected = await world.vault.customConnect(connect(api.baseUrl));
  expect(connected.failure).toEqual({ category: "incompatible", stage: "address", ollama: "old" });
  expect(api.at("/api/create")).toHaveLength(0);
  expect(api.at("/api/chat")).toHaveLength(0);
});

it("refuses a conflicting alias and leaves it as it was", async () => {
  const api = await ollama({ conflict: true });
  const world = vault();
  const connected = await world.vault.customConnect(connect(api.baseUrl));
  const checked = await world.vault.customCheck(connected.view?.draftId ?? "", MODEL);
  expect(checked.models[0]).toMatchObject({
    checked: false,
    state: "incompatible",
    ollama: "conflict",
  });
  // The existing alias is neither overwritten nor deleted.
  expect(api.at("/api/create")).toHaveLength(0);
  expect(api.at("/api/delete")).toHaveLength(0);
  expect(api.at("/api/chat")).toHaveLength(0);
});

it("words a model Ollama reports too little about as the model's, not as an old Ollama", async () => {
  const api = await ollama({ bare: true });
  const world = vault();
  const connected = await world.vault.customConnect(connect(api.baseUrl));
  expect(connected.failure).toBeUndefined();
  const checked = await world.vault.customCheck(connected.view?.draftId ?? "", MODEL);
  expect(checked.models[0]).toMatchObject({ checked: false, ollama: "info" });
});

it("takes a connection saved as Messages onto the native path too", async () => {
  const api = await ollama();
  const world = vault();
  const connected = await world.vault.customConnect({
    ...connect(api.baseUrl),
    protocol: "anthropic-messages",
  });
  expect(connected.view?.ollama).toBe(true);
});

it("refuses a model that does not fit in graphics memory at 65,536 tokens", async () => {
  const api = await ollama({ fits: 32_768 });
  const world = vault();
  const connected = await world.vault.customConnect(connect(api.baseUrl));
  const checked = await world.vault.customCheck(connected.view?.draftId ?? "", MODEL);
  expect(checked.models[0]).toMatchObject({ checked: false, ollama: "memory" });
});

it("refuses a model trained for less than 65,536 tokens", async () => {
  const api = await ollama({ trained: 16_384 });
  const world = vault();
  const connected = await world.vault.customConnect(connect(api.baseUrl));
  const checked = await world.vault.customCheck(connected.view?.draftId ?? "", MODEL);
  expect(checked.models[0]).toMatchObject({ checked: false, ollama: "window" });
  expect(api.at("/api/create")).toHaveLength(0);
});

it("leaves a server without Ollama's native API on the Chat Completions path", async () => {
  const api = await ollama({ plain: true });
  const world = vault();
  const connected = await world.vault.customConnect(connect(api.baseUrl));
  expect(connected.view?.ollama).toBeUndefined();
  expect(connected.failure).toBeUndefined();
});

it("reaches only the connection's own server, whatever address the native modules build", async () => {
  const api = await ollama();
  const transport = createCustomApiTransport({
    baseUrl: api.baseUrl,
    mode: "local",
    credential: { kind: "local-no-key" },
  });
  const fetcher = ollamaFetch(transport);
  const reply = await fetcher("http://elsewhere.invalid/v1/api/version");
  expect((await reply.json()) as unknown).toEqual({ version: "0.34.2" });
  expect(api.at("/api/version")).toHaveLength(1);
  // An operation outside the native set is refused before anything is sent.
  await expect(
    fetcher("http://elsewhere.invalid/api/pull", { method: "POST", body: "{}" }),
  ).rejects.toThrow(new CustomApiError("address").message);
  expect(api.at("/api/pull")).toHaveLength(0);
  transport.close();
});

it("moves a connection saved before Ollama was remembered onto the native path on its first turn, asking the server once", async () => {
  const api = await ollama();
  const world = vault();
  const connected = await world.vault.customConnect(connect(api.baseUrl));
  await world.vault.customCheck(connected.view?.draftId ?? "", MODEL);
  const account = await world.vault.customSave(connected.view?.draftId ?? "", false);
  // The file as an earlier build wrote it: no Ollama fact kept on the connection.
  const target = join(world.paths.accountsDir, account.providerId, account.id, "custom-auth.json");
  const saved = JSON.parse(readFileSync(target, "utf8"));
  delete saved.ollama;
  writeFileSync(target, JSON.stringify(saved));

  const restarted = AccountVault.create(world.paths);
  vaults.push(restarted);
  await restarted.warm();
  const runtime = await restarted.runtimeFor(account.id);
  const model = runtime.getModel(account.providerId, MODEL);
  if (!model) throw new Error("Saved model is missing");
  const turn = async (word: string) => {
    const reply = await runtime.completeSimple(model, {
      messages: [{ role: "user", content: word, timestamp: Date.now() }],
    });
    expect(reply.stopReason).toBe("stop");
  };
  await turn("first");
  const asked = api.at("/api/version").length;
  expect(asked).toBeGreaterThan(0);
  await turn("second");
  expect(api.at("/api/version")).toHaveLength(asked);
  expect(JSON.parse(readFileSync(target, "utf8")).ollama).toBe(true);
  expect(api.requests.some((request) => request.path === "/v1/chat/completions")).toBe(false);
  expect(api.at("/api/chat").every((chat) => chat.body.truncate === false)).toBe(true);
});
