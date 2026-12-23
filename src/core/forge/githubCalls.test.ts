import { describe, expect, it } from "vitest";
import type { CrewSupervisorOptions } from "../orchestrator/crewSupervisorOptions";
import { namedGitHubCallers } from "../orchestrator/githubCallers";
import { countedGitHubCalls, fetchCountedAs } from "./githubCalls";

/**
 * The ask: log X-RateLimit-Used and a per-caller count of the app's GitHub
 * calls. The header names and values are those GitHub answered with.
 */

const RESET = 1_797_994_836;
const MINUTE = 60_000;
const URL_ = "https://api.github.com/repos/o/r/pulls/7";

type Answer = { status?: number; used?: number; reset?: number; resource?: string };

function setup() {
  let now = 1_797_991_250_000;
  const lines: string[] = [];
  let next: Answer = {};
  const github = (async () => {
    const { status = 200, used, reset = RESET, resource = "core" } = next;
    const headers: Record<string, string> =
      used === undefined
        ? {}
        : {
            "x-ratelimit-limit": "5000",
            "x-ratelimit-remaining": String(5000 - used),
            "x-ratelimit-used": String(used),
            "x-ratelimit-reset": String(reset),
            "x-ratelimit-resource": resource,
          };
    return new Response(status === 304 ? null : "{}", { status, headers });
  }) as typeof fetch;
  const counted = countedGitHubCalls(
    github,
    (line) => lines.push(line),
    () => now,
  );
  return {
    counted,
    lines,
    call: async (answer: Answer, fetcher: typeof fetch = counted) => {
      next = answer;
      await fetcher(URL_);
    },
    pass: (ms: number) => {
      now += ms;
    },
  };
}

const HEADLINE = "api.github.com core: used";
const RESETS = "resets 2026-12-23T03:00:36.000Z; this app";

describe("the GitHub calls log", () => {
  it("says GitHub's used count beside each caller's calls, unchanged answers apart", async () => {
    const { counted, lines, call, pass } = setup();
    const watch = fetchCountedAs("check-watch", counted);
    await call({ used: 76 }, watch);
    await call({ used: 77 }, watch);
    await call({ used: 77, status: 304 }, watch);
    // Answered out of order: the used count never goes back.
    await call({ used: 75 });
    // A signed download carries no allowance and is no call.
    await call({});
    pass(5 * MINUTE);
    await call({ used: 143 }, watch);
    expect(lines).toEqual([
      `${HEADLINE} 76 of 5000, ${RESETS} 1 counted and 0 unchanged: check-watch 1`,
      `${HEADLINE} 143 of 5000, ${RESETS} 4 counted and 1 unchanged: check-watch 3 (+1 unchanged), other 1`,
    ]);
  });

  it("closes a window's tally when the next opens, and says at once that one is spent", async () => {
    const { lines, call } = setup();
    await call({ used: 4998 });
    await call({ used: 4999 });
    await call({ used: 5000, status: 403 });
    await call({ used: 5000, status: 403 });
    await call({ used: 1, reset: RESET + 3600 });
    expect(lines).toEqual([
      `${HEADLINE} 4998 of 5000, ${RESETS} 1 counted and 0 unchanged: other 1`,
      `${HEADLINE} 5000 of 5000, ${RESETS} 3 counted and 0 unchanged: other 3`,
      `${HEADLINE} 5000 of 5000, ${RESETS} 4 counted and 0 unchanged: other 4`,
      `${HEADLINE} 1 of 5000, resets 2026-12-23T04:00:36.000Z; this app 1 counted and 0 unchanged: other 1`,
    ]);
  });

  it("keeps GraphQL's allowance apart from the REST one", async () => {
    const { lines, call } = setup();
    await call({ used: 200 });
    await call({ used: 3, resource: "graphql" });
    expect(lines).toEqual([
      `${HEADLINE} 200 of 5000, ${RESETS} 1 counted and 0 unchanged: other 1`,
      `api.github.com graphql: used 3 of 5000, ${RESETS} 1 counted and 0 unchanged: other 1`,
    ]);
  });

  it("names a supervisor hook's calls after it has awaited something else", async () => {
    const { counted, lines, call } = setup();
    const hooks = {
      readRunWatch: async () => {
        await Promise.resolve();
        await call({ used: 12 }, fetchCountedAs("sign-in", counted));
      },
    } as unknown as CrewSupervisorOptions;
    namedGitHubCallers(hooks);
    await hooks.readRunWatch?.("t1", 1);
    expect(lines).toEqual([
      `${HEADLINE} 12 of 5000, ${RESETS} 1 counted and 0 unchanged: run-watch 1`,
    ]);
  });
});
