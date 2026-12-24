import { describe, expect, it, vi } from "vitest";
import { setup as batchHome, id } from "../../../tests/helpers/batchesHarness";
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
    call: async (answer: Answer, fetcher: typeof fetch = counted, init?: RequestInit) => {
      next = answer;
      await fetcher(URL_, init);
    },
    pass: (ms: number) => {
      now += ms;
    },
  };
}

const HEADLINE = "api.github.com core: used";
const RESETS = "resets 2026-12-23T03:00:36.000Z; this app since 2026-12-23T02:00:50.000Z:";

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
      `${HEADLINE} 76 of 5000, ${RESETS} 1 counted, 0 unchanged and 0 refused: check-watch 1`,
      `${HEADLINE} 143 of 5000, ${RESETS} 4 counted, 1 unchanged and 0 refused: check-watch 3 (+1 unchanged), other 1`,
    ]);
  });

  it("says at once that a window is spent, and counts the calls refused after it apart", async () => {
    const { lines, call, pass } = setup();
    await call({ used: 4999 });
    // The call that takes the last of the allowance is answered, with none remaining.
    await call({ used: 5000 });
    await call({ used: 5000, status: 403 });
    await call({ used: 5000, status: 429 });
    pass(MINUTE);
    const next = RESET + 3600;
    await call({ used: 1, reset: next });
    // A slow answer from the last window neither counts here nor marks this one spent.
    await call({ used: 5000, status: 403 });
    await call({ used: 5000, reset: next });
    const later = "resets 2026-12-23T04:00:36.000Z; this app since 2026-12-23T02:01:50.000Z:";
    expect(lines).toEqual([
      `${HEADLINE} 4999 of 5000, ${RESETS} 1 counted, 0 unchanged and 0 refused: other 1`,
      `${HEADLINE} 5000 of 5000, ${RESETS} 2 counted, 0 unchanged and 0 refused: other 2`,
      `${HEADLINE} 5000 of 5000, ${RESETS} 2 counted, 0 unchanged and 2 refused: other 2 (+2 refused)`,
      `${HEADLINE} 1 of 5000, ${later} 1 counted, 0 unchanged and 0 refused: other 1`,
      `${HEADLINE} 5000 of 5000, ${later} 2 counted, 0 unchanged and 0 refused: other 2`,
    ]);
  });

  it("keeps two accounts on one host apart, so one account's count does not hide the other's", async () => {
    const { lines, call } = setup();
    await call({ used: 100 }, undefined, { headers: { authorization: "token one" } });
    await call({ used: 40 }, undefined, { headers: { authorization: "token two" } });
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^api\.github\.com core [A-Za-z0-9_-]{6}: used 100 of 5000, /);
    expect(lines[1]).toMatch(/^api\.github\.com core [A-Za-z0-9_-]{6}: used 40 of 5000, /);
    expect(lines[0]?.split(":")[0]).not.toBe(lines[1]?.split(":")[0]);
  });

  it("keeps GraphQL's allowance apart from the REST one", async () => {
    const { lines, call } = setup();
    await call({ used: 200 });
    await call({ used: 3, resource: "graphql" });
    expect(lines).toEqual([
      `${HEADLINE} 200 of 5000, ${RESETS} 1 counted, 0 unchanged and 0 refused: other 1`,
      `api.github.com graphql: used 3 of 5000, ${RESETS} 1 counted, 0 unchanged and 0 refused: other 1`,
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
      `${HEADLINE} 12 of 5000, ${RESETS} 1 counted, 0 unchanged and 0 refused: run-watch 1`,
    ]);
  });

  it("names the batch pass's calls", async () => {
    const { counted, lines, call } = setup();
    const home = batchHome();
    const read = home.forge.changeFor;
    vi.spyOn(home.forge, "changeFor").mockImplementation(async (branch) => {
      await call({ used: 12 }, fetchCountedAs("sign-in", counted));
      return read(branch);
    });

    await home.approve({
      taskId: "t-change-1",
      branch: "inf/change-1",
      head: id("change 1"),
      title: "fix(meter): read the meter's dial as it shows",
      body: "- The dial reads as the meter shows it.",
      at: 1_000,
    });
    await home.pass();

    expect(lines).toEqual([
      `${HEADLINE} 12 of 5000, ${RESETS} 1 counted, 0 unchanged and 0 refused: batches 1`,
    ]);
  });
});
