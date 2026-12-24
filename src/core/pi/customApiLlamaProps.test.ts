import { createServer, type Server, type ServerResponse } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { listCustomApiModels } from "./customApiCheck";
import { type CustomApiTransport, createCustomApiTransport } from "./customApiTransport";

const servers: Server[] = [];
const transports: CustomApiTransport[] = [];
afterEach(async () => {
  for (const client of transports.splice(0)) client.close();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
async function fixture(
  handler: (request: { url?: string }, reply: ServerResponse) => void,
): Promise<string> {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing fixture address");
  return `http://127.0.0.1:${address.port}/v1`;
}

// FORK-471, part local-server-presets: llama.cpp's model list states no size, and its
// server states the window it started with in /props, beside /v1 at the server's root.
describe("the window a llama.cpp server states in /props", () => {
  const LIST = (...ids: string[]) => ({
    object: "list",
    data: ids.map((id) => ({ id, object: "model", owned_by: "llamacpp" })),
  });
  async function llamaServer(list: unknown, props: (res: ServerResponse) => void) {
    const paths: (string | undefined)[] = [];
    const base = await fixture((req, res) => {
      paths.push(req.url);
      if (req.url === "/props") return props(res);
      if (req.url?.endsWith("/models")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return void res.end(JSON.stringify(list));
      }
      res.writeHead(404).end();
    });
    const transport = createCustomApiTransport({
      baseUrl: base,
      mode: "local",
      credential: { kind: "local-no-key" },
      headers: [],
    });
    transports.push(transport);
    return { paths, transport };
  }
  const answer = (body: string) => (res: ServerResponse) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(body);
  };

  it("fills the one listed model's window from default_generation_settings.n_ctx", async () => {
    const { paths, transport } = await llamaServer(
      LIST("qwen3-4b"),
      answer(JSON.stringify({ default_generation_settings: { n_ctx: 32_768, n_predict: -1 } })),
    );
    expect(await listCustomApiModels(transport)).toEqual([{ id: "qwen3-4b", context: 32_768 }]);
    expect(paths).toContain("/props");
  });

  it("reads /props beside /v1 under the base path a reverse proxy adds", async () => {
    const paths: (string | undefined)[] = [];
    const base = await fixture((req, res) => {
      paths.push(req.url);
      res.writeHead(200, { "Content-Type": "application/json" });
      if (req.url === "/prefix/props") {
        return void res.end(JSON.stringify({ default_generation_settings: { n_ctx: 8192 } }));
      }
      res.end(JSON.stringify(LIST("qwen3-4b")));
    });
    const transport = createCustomApiTransport({
      baseUrl: base.replace(/\/v1$/, "/prefix/v1"),
      mode: "local",
      credential: { kind: "local-no-key" },
      headers: [],
    });
    transports.push(transport);
    expect(await listCustomApiModels(transport)).toEqual([{ id: "qwen3-4b", context: 8192 }]);
    expect(paths).toContain("/prefix/props");
  });

  it("leaves the window unstated when /props is refused or states none", async () => {
    for (const props of [
      (res: ServerResponse) => void res.writeHead(404).end(),
      answer(JSON.stringify({ default_generation_settings: {} })),
    ]) {
      const { transport } = await llamaServer(LIST("qwen3-4b"), props);
      expect(await listCustomApiModels(transport)).toEqual([{ id: "qwen3-4b" }]);
    }
  });

  it("asks a server that does not name llama.cpp as its owner for nothing", async () => {
    const { paths, transport } = await llamaServer(
      { data: [{ id: "claude-opus", type: "model" }] },
      answer(JSON.stringify({ default_generation_settings: { n_ctx: 8192 } })),
    );
    expect(await listCustomApiModels(transport)).toEqual([{ id: "claude-opus" }]);
    expect(paths).not.toContain("/props");
  });

  it("asks for no window when the list names several models, which one window cannot answer for", async () => {
    const { paths, transport } = await llamaServer(
      LIST("qwen3-4b", "gemma-3-4b"),
      answer(JSON.stringify({ default_generation_settings: { n_ctx: 8192 } })),
    );
    expect(await listCustomApiModels(transport)).toEqual([
      { id: "qwen3-4b" },
      { id: "gemma-3-4b" },
    ]);
    expect(paths).not.toContain("/props");
  });
});
