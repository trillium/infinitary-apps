import { createServer } from "node:http";
import { expect, type Page } from "@playwright/test";
import { SEAT_COMMAND_TOOL_NAME } from "../../src/core/axi/seatCommands";
import { parseServedInput } from "../../src/shared/servedFrame";
import { chatFrame, customChatText } from "../helpers/customApiDialect";
import { appCommandLine } from "../helpers/scriptedCalls";
import { fillCustomApi, saveCustomApi } from "./customApi";
import { chooseWhereFirstMateLives } from "./firstLaunch";
import { type LaunchedApp, launchApp } from "./launch";
import { promptInput } from "./prompt";
import { providerMessages } from "./providerRequest";

/**
 * A custom model server whose context summary a journey holds open, so the
 * first mate's condense lasts exactly as long as the journey needs. The
 * window is small enough that a few pasted logs make a real Pi session fold.
 */

const CTX = 49_152;
const MODEL = "nvidia/Qwen3.8-27B-NVFP4";

export type CondenseStub = {
  baseUrl: string;
  /** The raw bodies of the first mate's own requests, in order. */
  requests: string[];
  /** A summary request has arrived and is being held. */
  condensing(): boolean;
  /**
   * Answers the held summaries, and every later one until the next call: with
   * a summary, or with a server error, which fails the condense.
   */
  release(outcome?: "summary" | "failed"): void;
  close(): Promise<void>;
};

export async function startCondenseStub(): Promise<CondenseStub> {
  const requests: string[] = [];
  // One condense can ask for more than one summary, so a release answers them all.
  const held: ((outcome: "summary" | "failed") => void)[] = [];
  let released: "summary" | "failed" | undefined;
  let calls = 0;
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    if (req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({ data: [{ id: MODEL, context_length: CTX, max_output_tokens: 8192 }] }),
      );
      return;
    }
    const body = JSON.parse(raw) as {
      messages: { role: string; content: unknown }[];
      tools?: { function: { name: string } }[];
      stream_options?: { include_usage?: boolean };
    };
    const transcript = JSON.stringify(body);
    const approx = Math.ceil(
      (JSON.stringify(body.messages).length + JSON.stringify(body.tools ?? []).length) / 4,
    );
    const system = String(body.messages[0]?.content ?? "");
    const usage = body.stream_options?.include_usage ? { input: approx, output: 40 } : undefined;
    const stream = () => res.writeHead(200, { "Content-Type": "text/event-stream" });
    if (transcript.includes("synthetic API connection check")) {
      stream();
      if (transcript.includes("data:image/png;base64,")) res.end(customChatText("unknown"));
      else if (transcript.includes('"role":"tool"'))
        res.end(customChatText("FIRSTMATE_CUSTOM_API_OK"));
      else res.end(toolCall("check_call", "firstmate_echo", { text: "FIRSTMATE_CUSTOM_API_OK" }));
      return;
    }
    if (system.includes("context summarization assistant")) {
      const outcome =
        released ??
        (await new Promise<"summary" | "failed">((resolve) => {
          held.push(resolve);
        }));
      if (outcome === "failed") {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "The summary could not be written." } }));
        return;
      }
      stream();
      res.end(customChatText("## Goal\nThe captain pasted server logs for review.\n", usage));
      return;
    }
    stream();
    const firstmate = body.tools?.some((tool) => tool.function.name === SEAT_COMMAND_TOOL_NAME);
    if (!firstmate) {
      res.end(customChatText("Done.", usage));
      return;
    }
    requests.push(raw);
    if (body.messages.at(-1)?.role === "user") {
      calls += 1;
      res.end(
        toolCall(`call_${calls}`, SEAT_COMMAND_TOOL_NAME, {
          command: appCommandLine(
            {
              name: "emit_card",
              args: { title: `Noted part ${calls}`, body: "I read what you sent." },
            },
            true,
          ),
        }),
      );
      return;
    }
    res.end(customChatText("Shown on a card.", usage));
  });
  const release = (outcome: "summary" | "failed" = "summary") => {
    released = outcome;
    for (const answer of held.splice(0)) answer(outcome);
  };
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no address");
  return {
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    requests,
    condensing: () => held.length > 0 && released === undefined,
    release,
    close: async () => {
      release("failed");
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function toolCall(id: string, name: string, args: Record<string, unknown>): string {
  return `${
    chatFrame({
      tool_calls: [
        { index: 0, id, type: "function", function: { name, arguments: JSON.stringify(args) } },
      ],
    }) + chatFrame({}, "tool_calls")
  }data: [DONE]\n\n`;
}

/** Launches the app with its first mate on the stub's model. */
export async function launchOnStub(stub: CondenseStub): Promise<LaunchedApp> {
  const launched = await launchApp({ modelsJson: () => JSON.stringify({ providers: {} }) });
  const page = launched.page;
  await chooseWhereFirstMateLives(page, "here");
  await page.locator("[data-first-run-gate] [data-connect-custom-api]").click();
  await fillCustomApi(page, {
    name: "Small context model",
    address: stub.baseUrl,
    network: "local",
    pick: [MODEL],
  });
  expect(await saveCustomApi(page)).toBe("saved");
  await page.getByRole("button", { name: `Use ${MODEL}`, exact: true }).click();
  await expect(promptInput(page)).toBeEnabled({ timeout: 30_000 });
  return launched;
}

export const send = (page: Page, text: string) =>
  page.evaluate((words) => window.infinitary.conversation.send(words), text);

/** Sends from the message box, as the captain does, which brings the conversation forward. */
export async function type(page: Page, text: string): Promise<void> {
  const input = promptInput(page);
  await input.fill(text);
  await input.press("Enter");
  await expect(input).toHaveValue("");
}

function logPart(part: number): string {
  const lines = Array.from(
    { length: 120 },
    (_, i) =>
      `2026-12-22T03:${String(i % 60).padStart(2, "0")}:00 worker-${part}-${i % 13} INFO processed batch ${i} of shard ${(i * 31) % 97}`,
  );
  return `Here is log part ${part}, just acknowledge it:\n${lines.join("\n")}`;
}

/** Pastes logs, one turn each, until the first mate starts condensing and the stub holds it. */
export async function startCondense(page: Page, stub: CondenseStub): Promise<void> {
  await page.evaluate(() => {
    const state = window as unknown as { __idle: number };
    state.__idle = 0;
    window.infinitary.events.on((event) => {
      if (event.type === "firstmate_state" && !event.busy) state.__idle += 1;
    });
  });
  const idle = () => page.evaluate(() => (window as unknown as { __idle: number }).__idle);
  for (let part = 1; part <= 20 && !stub.condensing(); part++) {
    const before = await idle();
    await send(page, logPart(part));
    await expect
      .poll(async () => stub.condensing() || (await idle()) > before, { timeout: 30_000 })
      .toBe(true);
  }
  await expect.poll(() => stub.condensing(), { timeout: 30_000 }).toBe(true);
}

/**
 * The captain's segments of the request that carried `words` to the model:
 * how many times each message is in the conversation the model was last
 * sent, and what travelled with it. A context block quotes open messages, so
 * only the captain's own segments count.
 */
export function carried(stub: CondenseStub, words: readonly string[]) {
  const last = stub.requests.at(-1);
  const inputs = last
    ? providerMessages(last)
        .filter((message) => message.role === "user")
        .map((message) => parseServedInput(message.text) ?? [])
    : [];
  const spoken = inputs.map((segments) =>
    segments
      .filter((segment) => segment.kind === "user")
      .map((segment) => segment.body)
      .join("\n"),
  );
  const holding = spoken.flatMap((text, at) =>
    words.some((word) => text.includes(word)) ? [{ text, segments: inputs[at] ?? [] }] : [],
  );
  return {
    messages: holding.length,
    order: words
      .map((word) => ({ word, at: holding[0]?.text.indexOf(word) ?? -1 }))
      .filter((entry) => entry.at >= 0)
      .sort((a, b) => a.at - b.at)
      .map((entry) => entry.word),
    times: words.map((word) => spoken.reduce((n, text) => n + text.split(word).length - 1, 0)),
    contexts: holding
      .flatMap((entry) => entry.segments)
      .filter((segment) => segment.kind === "context").length,
  };
}
