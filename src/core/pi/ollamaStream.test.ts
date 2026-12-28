import { createServer, type Server } from "node:http";
import { isContextOverflow, type Model, normalizeContext } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it } from "vitest";
import { ollamaStream } from "./ollamaStream";

/**
 * The review of the usage ledger's request marks: the local model's stream
 * awaits each raw-event observer in chunk order, as Pi's own adapters do, so
 * an observer's failure ends the reply and the reply never ends before them.
 */
describe("a local model's raw-event observer", () => {
  const servers: Server[] = [];
  afterEach(async () => {
    for (const server of servers.splice(0))
      await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  /** A local stand-in for Ollama's native chat: one streamed answer and its final counts. */
  async function local(): Promise<string> {
    const server = createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/x-ndjson" });
      res.end(
        [
          { message: { content: "Four." } },
          { done: true, done_reason: "stop", prompt_eval_count: 1_200, eval_count: 3 },
        ]
          .map((chunk) => `${JSON.stringify(chunk)}\n`)
          .join(""),
      );
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing local address");
    return `http://127.0.0.1:${address.port}/v1`;
  }

  const model = {
    id: "local-model",
    name: "Local model",
    api: "openai-completions",
    provider: "local",
    baseUrl: "http://127.0.0.1:9/v1",
    reasoning: false,
    input: ["text"],
    contextWindow: 32_000,
    maxTokens: 1_000,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  } as Model<"openai-completions">;
  const context = normalizeContext({
    messages: [{ role: "user", content: "What is 2 + 2?", timestamp: 0 }],
  });

  async function stream(observe: (chunk: unknown) => Promise<void>) {
    const baseUrl = await local();
    const run = ollamaStream(
      { baseUrl, model: model.id, apiKey: "local" },
      { alias: "local-model", contextWindow: 32_000, thinking: false, vision: false },
    );
    return run(model, context, {
      onProviderStreamEvent: (chunk) => observe(chunk),
    }).result();
  }

  it("ends the reply only after every observer finished, in chunk order", async () => {
    const seen: unknown[] = [];
    const reply = await stream(async (chunk) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      seen.push((chunk as { done?: boolean }).done === true ? "final" : "answer");
    });
    expect(reply.stopReason).toBe("stop");
    expect(seen).toEqual(["answer", "final"]);
  });

  it("ends the reply as an error when an observer fails", async () => {
    const reply = await stream(async () => {
      throw new Error("The observer could not read the chunk.");
    });
    expect(reply.stopReason).toBe("error");
    expect(reply.errorMessage).toBe("The observer could not read the chunk.");
  });
});

// Ollama 0.34.2 and newer refuse a chat past its window under shift:false with this 400.
describe("a prompt past the local model's window", () => {
  it("fails as the overflow a session shortens its conversation on", async () => {
    const server = createServer((_req, res) => {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          error:
            "the prompt is longer than the context length currently available to the model; shorten the prompt, adjust the context length in settings, or use a model with a longer context length",
        }),
      );
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Missing local address");
      const run = ollamaStream(
        { baseUrl: `http://127.0.0.1:${address.port}/v1`, model: "m", apiKey: "local" },
        { alias: "m", contextWindow: 32_000, thinking: false, vision: false },
      );
      const reply = await run(
        {
          id: "m",
          name: "m",
          api: "openai-completions",
          provider: "local",
          baseUrl: "",
          reasoning: false,
          input: ["text"],
          contextWindow: 32_000,
          maxTokens: 1_000,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        } as Model<"openai-completions">,
        normalizeContext({ messages: [{ role: "user", content: "Hi", timestamp: 0 }] }),
        {},
      ).result();
      expect(reply.stopReason).toBe("error");
      expect(isContextOverflow(reply)).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
