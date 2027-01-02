/**
 * Time a limit counts only while the app could answer
 * (docs/helper/fork_crew-host.md): a call that waits for an app being replaced
 * or started again would otherwise run into the action gate's 60 seconds or the
 * command channel's, which bound an app that is there and does not answer.
 */
export type CountedTime = {
  /** Runs `then` once `ms` of counted time passed, unless the answer is called first. */
  after(ms: number, then: () => void): () => void;
};

/** Every millisecond counts, as on any computer with no crew host. */
export const everyMoment: CountedTime = {
  after: (ms, then) => {
    const timer = setTimeout(then, ms);
    timer.unref?.();
    return () => clearTimeout(timer);
  },
};

/** Aborts, as `AbortSignal.timeout` does, once `ms` of counted time passed. */
export function timeoutIn(time: CountedTime = everyMoment, ms: number): AbortSignal {
  if (time === everyMoment) return AbortSignal.timeout(ms);
  const controller = new AbortController();
  time.after(ms, () =>
    // i18n-exempt: an abort's reason, as `AbortSignal.timeout` words it
    controller.abort(new DOMException("The operation timed out.", "TimeoutError")),
  );
  return controller.signal;
}

type Limit = { left: number; since: number; timer: NodeJS.Timeout | undefined; then: () => void };

/** The time an app is on the link: it stands still while none is. */
export class LinkedTime implements CountedTime {
  private readonly limits = new Set<Limit>();
  private linked = false;

  after(ms: number, then: () => void): () => void {
    const limit: Limit = { left: ms, since: 0, timer: undefined, then };
    this.limits.add(limit);
    if (this.linked) this.run(limit);
    return () => {
      clearTimeout(limit.timer);
      this.limits.delete(limit);
    };
  }

  back(): void {
    if (this.linked) return;
    this.linked = true;
    for (const limit of this.limits) this.run(limit);
  }

  away(): void {
    if (!this.linked) return;
    this.linked = false;
    for (const limit of this.limits) {
      clearTimeout(limit.timer);
      limit.left = Math.max(0, limit.left - (performance.now() - limit.since));
    }
  }

  private run(limit: Limit): void {
    limit.since = performance.now();
    limit.timer = setTimeout(() => {
      this.limits.delete(limit);
      limit.then();
    }, limit.left);
    limit.timer.unref();
  }
}
