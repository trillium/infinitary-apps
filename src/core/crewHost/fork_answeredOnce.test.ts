import { expect, test } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { NotHeldHere } from "../placed/placedCallbacks";
import { PlacedLedger } from "../placed/placedLedger";
import { AnsweredOnce } from "./fork_answeredOnce";

/**
 * The fork's hot swap plan (2026-12-30), part 6: "tool, gate and hook callbacks
 * go to the app under a callId and wait while the app is away", with "one
 * answer per call". The ledger is the task's real one; each start of the app
 * reads it again from its folder.
 */

const searched = { callId: "call-search", name: "web_search", args: { query: "tides" } };
const placed = { callId: "call-place", name: "place_panel", args: { panel: "tide-table" } };

function start(dir: string) {
  const ledger = new PlacedLedger(dir);
  const app = { ending: false };
  const once = new AnsweredOnce(() => app.ending);
  const side = { ledger, through: () => 7 };
  return {
    app,
    ask: (asked: typeof searched | typeof placed, run: () => Promise<unknown>) =>
      once.answer(side, "host:tool", asked, run),
  };
}

test("an ask that comes again is answered as it was, here and by the next start of the app", async () => {
  const dir = scratchDir("infinitary-answered-once-");
  let ran = 0;
  const run = async () => {
    ran += 1;
    return { text: `answer ${ran}` };
  };
  const first = start(dir);
  expect(await Promise.all([first.ask(searched, run), first.ask(searched, run)])).toEqual([
    { text: "answer 1" },
    { text: "answer 1" },
  ]);
  expect(await start(dir).ask(searched, run)).toEqual({ text: "answer 1" });
  expect(ran).toBe(1);
});

test("a refusal is an answer, and one that came of the app's own end is not", async () => {
  const dir = scratchDir("infinitary-answered-once-refused-");
  const fails = (error: Error) => async () => {
    throw error;
  };
  const first = start(dir);
  await expect(first.ask(searched, fails(new Error("No search is left today.")))).rejects.toThrow(
    "No search is left today.",
  );
  await expect(start(dir).ask(searched, async () => "found")).rejects.toThrow(
    "No search is left today.",
  );

  const later = { ...searched, callId: "call-later" };
  await expect(first.ask(later, fails(new NotHeldHere("Not here yet.")))).rejects.toThrow();
  first.app.ending = true;
  await expect(first.ask(later, fails(new Error("The database is closed.")))).rejects.toThrow();
  expect(await start(dir).ask(later, async () => "found")).toBe("found");
});

test("a panel the app was placing as it ended is never placed twice, and a search is made again", async () => {
  const dir = scratchDir("infinitary-answered-once-cut-");
  const never = () => new Promise<unknown>(() => {});
  const first = start(dir);
  void first.ask(placed, never);
  void first.ask(searched, never);
  // Its begun mark is in the ledger before the panel is touched.
  await expect.poll(() => new PlacedLedger(dir).answered("call-place:begun")).toBeDefined();

  const next = start(dir);
  let placedAgain = false;
  await expect(
    next.ask(placed, async () => {
      placedAgain = true;
    }),
  ).rejects.toThrow("may already be done. Read the panel where you placed it");
  expect(placedAgain).toBe(false);
  expect(await next.ask(searched, async () => "found")).toBe("found");
});
