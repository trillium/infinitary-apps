import {
  clip,
  TRAIL_OUTCOME_WAIT_MS,
  TRAIL_SETTLE_MS,
  TRAIL_STACK_MAX,
  type TrailCall,
  type TrailNote,
  type TrailTarget,
  type TrailWindowState,
  trailOutcomeOf,
} from "@shared/interactionTrail";
import type { TrailPress, WindowTrail } from "@shared/windowApi";

/** The page's trail but its export, which the window API sends itself. */
export type PageTrail = Omit<WindowTrail, "export">;

/** What the bridge sends the app on: its own invoke, never the traced one. */
type Invoke = (channel: string, ...args: unknown[]) => Promise<unknown>;

type Press = {
  id: string;
  at: number;
  calls: TrailCall[];
  /** Requests and frame actions it started that have not answered yet. */
  pending: number;
  /** The page said its settle window passed, and what it saw then. */
  settled: boolean;
  changed: boolean;
  state?: TrailWindowState;
  raised?: string;
  closed: boolean;
  wait: ReturnType<typeof setTimeout> | null;
};

type Answer = { ok: true; declined?: boolean } | { ok: false; error: string };

/** The trail's own requests, which no press starts. */
const OWN = "inf:trail:";

function randomId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function stackOf(error: unknown): string | undefined {
  return error instanceof Error && error.stack ? clip(error.stack, TRAIL_STACK_MAX) : undefined;
}

/**
 * The window's half of the interaction trail (docs/interaction-trail.md),
 * kept in the preload because every request the page sends passes through
 * it: a press the page reports opens a settle window, and each request the
 * page sends while one is open is that press's handler. Its note goes to
 * the app just before the request itself, on the same channel to the
 * app's process, so the app reads the request's correlation id off the
 * note that came first. The press's outcome is written once the page says
 * what it saw and every request it started has answered.
 */
export function createTrail(
  invoke: Invoke,
  now: () => number = Date.now,
  newId: () => string = randomId,
): { trace: (inner: Invoke) => Invoke; page: PageTrail } {
  const presses = new Map<string, Press>();
  const frameSteps = new Map<string, (answer: Answer) => void>();
  let lastPressAt: number | null = null;
  let stepCount = 0;

  const note = (written: TrailNote) => {
    invoke("inf:trail:note", written).catch(() => {});
  };

  /** The newest press whose settle window is still open. */
  const settling = (): Press | undefined => {
    let newest: Press | undefined;
    for (const press of presses.values())
      if (
        !press.closed &&
        now() - press.at <= TRAIL_SETTLE_MS &&
        (!newest || press.at >= newest.at)
      )
        newest = press;
    return newest;
  };

  const finish = (press: Press) => {
    if (press.closed) return;
    press.closed = true;
    if (press.wait) clearTimeout(press.wait);
    presses.delete(press.id);
    const outcome =
      press.pending > 0
        ? {
            result: "error" as const,
            // i18n-exempt: a trail record's words, read in the exported file, never shown in the window
            message: `a request was still unanswered ${TRAIL_OUTCOME_WAIT_MS / 1000} s after the press`,
          }
        : trailOutcomeOf(press.calls, press.changed, press.raised);
    note({
      kind: "outcome",
      id: press.id,
      at: now(),
      ...outcome,
      calls: press.calls.length,
      ...(press.state ? { state: press.state } : {}),
    });
  };

  const settleIfDone = (press: Press) => {
    if (press.settled && press.pending === 0) finish(press);
  };

  const step = (
    press: Press,
    via: "call" | "frame",
    action: string,
    target: TrailTarget = {},
    state?: TrailWindowState,
  ): ((answer: Answer) => void) => {
    press.pending += 1;
    note({
      kind: "handler",
      id: press.id,
      at: now(),
      via,
      action,
      ...target,
      ...(state ? { state } : {}),
    });
    let answered = false;
    return (answer) => {
      if (answered) return;
      answered = true;
      press.calls.push({ action, ...answer });
      press.pending -= 1;
      settleIfDone(press);
    };
  };

  const begin = (facts: TrailPress): string => {
    const id = newId();
    const at = now();
    lastPressAt = at;
    const press: Press = {
      id,
      at,
      calls: [],
      pending: 0,
      settled: false,
      changed: false,
      closed: false,
      wait: null,
    };
    press.wait = setTimeout(() => finish(press), TRAIL_OUTCOME_WAIT_MS);
    presses.set(id, press);
    note({ kind: "interaction", id, at, ...facts });
    return id;
  };

  const raise = (message: string, stack: string | undefined) => {
    const press = settling();
    if (press) press.raised ??= message;
    note({
      kind: "error",
      ...(press ? { id: press.id } : {}),
      at: now(),
      message: clip(message),
      ...(stack ? { stack: clip(stack, TRAIL_STACK_MAX) } : {}),
      ...(!press && lastPressAt !== null ? { sinceLastPressMs: now() - lastPressAt } : {}),
    });
  };

  const trace =
    (inner: Invoke): Invoke =>
    (channel, ...args) => {
      const press = channel.startsWith(OWN) ? undefined : settling();
      if (!press) return inner(channel, ...args);
      // The note goes first: the app pairs it with the request that follows it.
      const done = step(press, "call", channel);
      const asked = inner(channel, ...args);
      asked.then(
        () => done({ ok: true }),
        (error: unknown) => {
          done({ ok: false, error: clip(messageOf(error)) });
          note({
            kind: "error",
            id: press.id,
            at: now(),
            message: clip(`${channel}: ${messageOf(error)}`),
            ...(stackOf(error) ? { stack: stackOf(error) } : {}),
          });
        },
      );
      return asked;
    };

  const page: PageTrail = {
    kept: true,
    begin,
    pressing: () => settling()?.id ?? null,
    settle: (id, seen) => {
      const press = presses.get(id);
      if (!press) return;
      press.settled = true;
      press.changed ||= seen.changed;
      press.state = seen.state;
      settleIfDone(press);
    },
    frameStep: (id, action, target, state) => {
      const press = presses.get(id);
      if (!press || press.closed) return null;
      const token = `${id}:${++stepCount}`;
      frameSteps.set(token, step(press, "frame", action, target, state));
      return token;
    },
    frameDone: (token, answer) => {
      const done = frameSteps.get(token);
      frameSteps.delete(token);
      done?.(answer.ok ? answer : { ok: false, error: clip(answer.error) });
    },
    error: (message, stack) => raise(message, stack),
  };
  return { trace, page };
}
