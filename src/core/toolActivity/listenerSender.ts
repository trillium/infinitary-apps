import { readFile } from "node:fs/promises";
import { homedir, hostname } from "node:os";
import { join } from "node:path";
import { toolCallBodies } from "./listenerFormat";
import { onToolActivity, onToolActivitySwitch, type ToolActivityEvent } from "./toolActivity";

/**
 * Sends the tool-call feed to the fleet's event listener (docs/tool-activity.md,
 * "The event listener"): an OpenTelemetry Collector on the home computer's
 * tailnet that copies each log record to Sidecar. A fork feature, so it lives
 * beside the feed and the core starts it with one line.
 */

/** Where the listener takes OTLP/HTTP JSON; the collector's receiver is on port 4318. */
export const LISTENER_URL = "http://ultra:4318/v1/logs";
/** The senders' bearer token, a file the person's installer keeps at 0600 and nothing commits or prints. */
export const LISTENER_TOKEN_FILE = join(homedir(), ".config", "otel-listener", "sender.token");

/** Events heard within this long go in one request. */
const BATCH_MS = 1_000;
const BATCH_MAX = 50;
/** What waits for a listener that is away; the oldest goes first, as the feed's own memory does. */
const QUEUE_MAX = 200;
const REQUEST_MS = 5_000;
/** After requests that failed in a row the next waits this long, the last for every one after. */
const RETRY_MS = [30_000, 60_000, 120_000, 240_000, 300_000];

export type ListenerSenderOptions = {
  /** Whether this computer may send over the network (the organization's policy). */
  allowed(): boolean;
  url?: string;
  tokenFile?: string;
  computer?: string;
  fetch?: typeof fetch;
  /** Replaces the timers' waits; tests only. */
  batchMs?: number;
  retryMs?: readonly number[];
};

/** Settings for the listener, with the environment's answers over the built-in ones. */
export function listenerSettings(env: NodeJS.ProcessEnv = process.env): {
  url: string;
  tokenFile: string;
} {
  return {
    url: env.INFINITARY_EVENT_LISTENER_URL || LISTENER_URL,
    tokenFile: env.INFINITARY_EVENT_LISTENER_TOKEN_FILE || LISTENER_TOKEN_FILE,
  };
}

/** Starts sending; returns the stop the core's dispose calls. Never throws, and never changes a call's answer. */
export function startListenerSender(options: ListenerSenderOptions): () => void {
  const settings = listenerSettings();
  const url = options.url ?? settings.url;
  const tokenFile = options.tokenFile ?? settings.tokenFile;
  const computer = options.computer ?? hostname();
  const send = options.fetch ?? fetch;
  const batchMs = options.batchMs ?? BATCH_MS;
  const retry = options.retryMs ?? RETRY_MS;
  let queue: ToolActivityEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  let sending = false;
  let stopped = false;

  const arm = (wait: number) => {
    if (timer || stopped) return;
    timer = setTimeout(() => {
      timer = undefined;
      void flush();
    }, wait);
    timer.unref?.();
  };

  async function flush(): Promise<void> {
    if (sending || stopped || queue.length === 0) return;
    sending = true;
    const batch = queue.splice(0, BATCH_MAX);
    try {
      // Read for each request: the installer may put the file down after the app started.
      const token = (await readFile(tokenFile, "utf8").catch(() => "")).trim();
      // With no token the listener would refuse every request, so nothing waits for one.
      if (!token || !options.allowed()) {
        queue = [];
        return;
      }
      const response = await send(url, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify(toolCallBodies(batch, computer).logs),
        signal: AbortSignal.timeout(REQUEST_MS),
      });
      if (!response.ok) throw new Error(`listener answered ${response.status}`);
      failures = 0;
    } catch {
      // The listener being away is the feed's own business: keep the newest and try later.
      queue = [...batch, ...queue].slice(-QUEUE_MAX);
      failures += 1;
    } finally {
      sending = false;
      if (!stopped && queue.length > 0)
        arm(failures === 0 ? batchMs : (retry[Math.min(failures, retry.length) - 1] ?? batchMs));
    }
  }

  const stopHearing = onToolActivity((event) => {
    queue.push(event);
    if (queue.length > QUEUE_MAX) queue = queue.slice(-QUEUE_MAX);
    if (failures === 0) arm(batchMs);
  });
  // Off forgets what the feed kept, so what waited to leave goes too.
  const stopSwitch = onToolActivitySwitch((on) => {
    if (!on) queue = [];
  });
  return () => {
    stopped = true;
    stopHearing();
    stopSwitch();
    if (timer) clearTimeout(timer);
    queue = [];
  };
}
