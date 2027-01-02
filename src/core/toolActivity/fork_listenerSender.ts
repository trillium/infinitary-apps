import { readFile } from "node:fs/promises";
import { homedir, hostname } from "node:os";
import { join } from "node:path";
import { postOtlpHttp } from "../claude/claudeReporting";
import { toolCallBodies } from "./fork_listenerFormat";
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
  /**
   * Whether this run is a packaged home. A development run, a test and a
   * journey start the core too, and none of them may post to the fleet's real
   * listener with its real token, so only a packaged app sends.
   */
  packaged: boolean;
  /** Whether this computer may send over the network (the organization's policy). */
  allowed(): boolean;
  url?: string;
  tokenFile?: string;
  computer?: string;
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
  const batchMs = options.batchMs ?? BATCH_MS;
  const retry = options.retryMs ?? RETRY_MS;
  if (!options.packaged) return () => {};
  let queue: ToolActivityEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  let sending = false;
  let stopped = false;
  // Counts the switch's turns off: a batch that began before one is dropped, not sent.
  let generation = 0;

  const wait = () =>
    failures === 0 ? batchMs : (retry[Math.min(failures, retry.length) - 1] ?? batchMs);

  const arm = () => {
    if (timer || stopped || sending) return;
    timer = setTimeout(() => {
      timer = undefined;
      void flush();
    }, wait());
    timer.unref?.();
  };

  async function deliver(batch: ToolActivityEvent[], began: number): Promise<boolean> {
    // Read for each request: the installer may put the file down after the app started.
    const token = (await readFile(tokenFile, "utf8").catch(() => "")).trim();
    // With no token the listener would refuse every request, so nothing waits for one.
    if (!token || !options.allowed()) return true;
    // The switch may have gone off while the token was read or inside allowed().
    if (began !== generation || stopped) return true;
    const answer = await postOtlpHttp(
      url,
      undefined,
      Buffer.from(JSON.stringify(toolCallBodies(batch, computer).logs)),
      "application/json",
      // i18n-exempt: an HTTP header, never shown to a person
      { authorization: `Bearer ${token}` },
      REQUEST_MS,
    );
    return answer.status >= 200 && answer.status < 300;
  }

  async function flush(): Promise<void> {
    if (sending || stopped || queue.length === 0) return;
    sending = true;
    const began = generation;
    const batch = queue.splice(0, BATCH_MAX);
    let delivered = false;
    try {
      delivered = await deliver(batch, began);
    } catch {
      // Whatever went wrong is the feed's own business, never a call's.
    }
    sending = false;
    if (delivered) failures = 0;
    else if (began === generation && !stopped) {
      // The listener is away: keep the newest and try again later.
      queue = [...batch, ...queue].slice(-QUEUE_MAX);
      failures += 1;
    }
    if (queue.length > 0) arm();
  }

  const stopHearing = onToolActivity((event) => {
    queue.push(event);
    if (queue.length > QUEUE_MAX) queue = queue.slice(-QUEUE_MAX);
    arm();
  });
  // Off forgets what the feed kept, so what waited to leave goes too.
  const stopSwitch = onToolActivitySwitch((on) => {
    if (on) return;
    generation += 1;
    queue = [];
    failures = 0;
  });
  return () => {
    stopped = true;
    stopHearing();
    stopSwitch();
    if (timer) clearTimeout(timer);
    queue = [];
  };
}
