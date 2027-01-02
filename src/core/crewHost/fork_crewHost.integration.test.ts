import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { CONNECTION_MAX_FRAME_BYTES } from "@shared/connection";
import { afterEach, expect, test, vi } from "vitest";
import {
  buildNamed,
  crewHostWorld,
  everyWord,
  TASK,
} from "../../../tests/helpers/fork_crewHostWorld";
import { ConversationNotOpenError } from "../connection/conversationNotOpen";
import { OrderTooLongError } from "../connection/orderFrame";
import type { ModelSession } from "../session/session";
import { HostClient } from "./fork_hostClient";
import { hostPlaces, hostsDir, seeHosts } from "./fork_hostFolder";

/**
 * The crew host's promises (the fork's hot swap plan, 2026-12-30, part 5: "A
 * crew host that outlives the app, holding scripted conversations only"), over
 * the real host, link, outbox and ledger (`crewHostWorld`).
 */

vi.setConfig({ testTimeout: 15_000 });

const worlds: ReturnType<typeof crewHostWorld>[] = [];
const world = (...args: Parameters<typeof crewHostWorld>) => {
  const made = crewHostWorld(...args);
  worlds.push(made);
  return made;
};
afterEach(async () => {
  for (const each of worlds.splice(0)) await each.end();
});

test("a turn goes on with no app there, and the next start of the app reads every event once", async () => {
  const crew = world({ turn: { words: 300, everyMs: 5 } });
  const first = await crew.startApp();
  void crew.play(first);
  await expect.poll(() => crew.words(first.run).length).toBeGreaterThan(20);

  await first.close();
  const left = crew.outbox().length;
  await expect.poll(() => crew.outbox().length).toBeGreaterThan(left + 50);

  const second = await crew.startApp();
  await crew.play(second);
  expect(crew.words(second.run)).toBe(everyWord(300));
  expect(second.run).toBe(first.run + 1);
});

/**
 * The fork's hot swap plan (2026-12-30), part 6: a restart of the app reads "no
 * cut turn". Words sent into a turn that runs are refused, which fails the task.
 */
test("words that wait for a crewmate go to it only once the app that started follows its turn", async () => {
  // Its second word comes long after the app is back, so nothing it says tells that it runs.
  const crew = world({ turn: { words: 2, everyMs: 2_000 } });
  const first = await crew.startApp();
  void crew.play(first);
  await expect.poll(() => crew.words(first.run)).toBe("1 ");
  await first.close();

  const second = await crew.startApp(buildNamed("one"), async (app) => {
    await expect.poll(async () => (await seeHosts(crew.dataDir))[0]?.note?.run).toBe(app.run);
    await delay(50);
    expect(app.ready(TASK)).toBe(false);
  });
  await expect.poll(() => second.ready(TASK)).toBe(true);
  await crew.play(second);
  expect(crew.words(second.run)).toBe(everyWord(2));
  expect(crew.heard().filter((line) => "waiting" in line)).toEqual([
    { run: second.run, waiting: "sent to a turn the app follows" },
  ]);
});

test("a tool call made while no app is there waits for the next one, which answers it once", async () => {
  const note = { at: 60, tool: "note_progress", args: { text: "halfway" } };
  const crew = world({ turn: { words: 100, everyMs: 5, calls: [note] } });
  const first = await crew.startApp();
  void crew.play(first);
  await expect.poll(() => crew.words(first.run).length).toBeGreaterThan(0);
  await first.close();
  await expect.poll(() => crew.outbox().at(-1)?.event.type).toBe("tool_start");

  const second = await crew.startApp();
  await crew.play(second);
  expect(crew.heard().filter((line) => "progress" in line)).toEqual([
    { run: second.run, progress: "halfway" },
  ]);
  expect(crew.words(second.run)).toBe(everyWord(100));
});

test("a host answers only the newest start of the app it has heard", async () => {
  const crew = world({ turn: { words: 400, everyMs: 5 } });
  const first = await crew.startApp();
  void crew.play(first).catch(() => undefined);
  await expect.poll(() => crew.words(first.run).length).toBeGreaterThan(0);

  const second = await crew.startApp();
  await expect.poll(() => crew.superseded).toEqual([second.run]);
  const heardByFirst = crew.words(first.run);
  await crew.play(second);
  expect(crew.words(first.run)).toBe(heardByFirst);
  expect(crew.words(second.run)).toBe(everyWord(400));
});

test("a host refuses an order for a conversation it does not hold as not open, as a work computer does", async () => {
  const crew = world();
  const id = "0123456789ab";
  await crew.startHost(id, buildNamed("one"));
  let client: HostClient | undefined;
  await new Promise<void>((resolve) => {
    client = new HostClient({
      id,
      dir: join(hostsDir(crew.dataDir), id),
      run: 1,
      welcomed: async () => resolve(),
      answer: async () => ({}),
      away: () => {},
      refused: () => {},
      log: () => {},
    });
  });
  const steer = { orderId: "steer:1", task: TASK, text: "go on" };
  await expect(client?.order("inf:session:steer", [steer])).rejects.toThrow(
    ConversationNotOpenError,
  );
  client?.close();
});

/**
 * docs/helper/fork_crew-host.md, "The link": words longer than one frame are
 * refused alone, as another computer's are, so they go back to wait and the
 * turn they were for goes on.
 */
test("words too long for the link are refused without ending it", async () => {
  const crew = world();
  const app = await crew.startApp();
  const session = await crew.open(app);
  const spoken: string[] = [];
  session.subscribe((event) => {
    if (event.type === "assistant_delta") spoken.push(event.text);
  });
  const turn = session.prompt(JSON.stringify({ words: 20, everyMs: 50 }));
  await expect.poll(() => spoken.length).toBeGreaterThan(0);
  await expect(session.steer("x".repeat(CONNECTION_MAX_FRAME_BYTES))).rejects.toBeInstanceOf(
    OrderTooLongError,
  );
  await turn;
  expect(spoken.join("")).toBe(everyWord(20));
});

test("a host that starts leaves another's shell keys, Secrets runs and artifacts alone", async () => {
  const crew = world();
  const app = await crew.startApp();
  await crew.play(app);
  const [id = ""] = await crew.hostIds();
  const places = hostPlaces(join(hostsDir(crew.dataDir), id));
  for (const place of [places.secretRuns, places.artifacts])
    crew.makeFolder("hosts", id, place.split("/").at(-1) ?? "", "in-use");
  const keys = readdirSync(places.taskChannel);
  expect(keys.filter((name) => name.endsWith(".key"))).toHaveLength(1);

  await crew.startHost("0123456789ab", buildNamed("two"));

  expect(readdirSync(places.taskChannel)).toEqual(keys);
  expect(readdirSync(places.secretRuns)).toEqual(["in-use"]);
  expect(readdirSync(places.artifacts)).toEqual(["in-use"]);
});

test("a host that holds nothing ends, and the app takes its folder away", async () => {
  const crew = world({ restMs: 200 });
  const host = await crew.startHost("0123456789ab", buildNamed("one"));
  await host.ended;
  const [seen] = await seeHosts(crew.dataDir);
  expect(seen?.pid).toBeNull();
  expect(seen?.note?.endedAt).toBeDefined();

  await crew.startApp();
  await expect.poll(crew.hostIds).toEqual([]);
});

test("a conversation that opens as the host ends opens in another one", async () => {
  let atEnd = () => {};
  const crew = world({ restMs: 200, logged: (line) => line.includes("and ends") && atEnd() });
  const ending = await crew.startHost("0123456789ab", buildNamed("one"));
  const app = await crew.startApp(buildNamed("one"));
  const opened = new Promise<ModelSession>((resolve, reject) => {
    atEnd = () => {
      atEnd = () => {};
      crew.open(app).then(resolve, reject);
    };
  });
  await (await opened).prompt(JSON.stringify(crew.script.turn));
  await ending.ended;
  await expect.poll(crew.hostIds).not.toContain("0123456789ab");
  expect(await crew.hostIds()).toHaveLength(1);
});

test("a turn stays in the host that started it, and the next one opens in the newest build's", async () => {
  const crew = world({ restMs: 200, turn: { words: 200, everyMs: 5 } });
  const old = await crew.startApp(buildNamed("one"));
  void crew.play(old);
  await expect.poll(() => crew.words(old.run).length).toBeGreaterThan(0);
  const [oldHost] = await crew.hostIds();
  await old.close();

  const app = await crew.startApp(buildNamed("two"));
  await crew.play(app);
  expect(crew.words(app.run)).toBe(everyWord(200));
  // The older host gives the resting conversation up, and then holds nothing.
  await expect.poll(crew.hostIds).toEqual([]);

  const session = await crew.open(app);
  const [newHost] = await crew.hostIds();
  expect(newHost).not.toBe(oldHost);
  const spoken: string[] = [];
  session.subscribe((event) => {
    if (event.type === "assistant_delta") spoken.push(event.text);
  });
  await session.prompt(JSON.stringify({ words: 3, everyMs: 0 }));
  expect(spoken.join("")).toBe("1 2 3 ");
  expect(
    existsSync(
      join(crew.paths.crewmatesDir, TASK, "sessions", `${session.sessionId}.scripted.jsonl`),
    ),
  ).toBe(true);
});

/**
 * docs/helper/fork_crew-host.md, "The process": a host of an older build
 * "gives each conversation up as it comes to rest; its next turn opens in the
 * newest build's host". Words sent in that moment failed their task, since
 * they reached the conversation its host had given up.
 */
test("an older build's host keeps a conversation the crew has words for, and gives it up once it has none", async () => {
  const crew = world({ restMs: 200, turn: { words: 3, everyMs: 0 } });
  const old = await crew.startApp(buildNamed("one"));
  await crew.play(old);
  const [oldHost] = await crew.hostIds();
  await old.close();

  const app = await crew.startApp(buildNamed("two"));
  const session = await crew.open(app);
  const putDown = vi.spyOn(app.scripted, "putDown").mockResolvedValue(false);
  await expect.poll(() => putDown.mock.calls.length, { timeout: 10_000 }).toBeGreaterThan(1);
  const spoken: string[] = [];
  session.subscribe((event) => {
    if (event.type === "assistant_delta") spoken.push(event.text);
  });
  await session.prompt(JSON.stringify({ words: 2, everyMs: 0 }));
  expect(spoken.join("")).toBe("1 2 ");
  expect(await crew.hostIds()).toEqual([oldHost]);

  putDown.mockRestore();
  await expect.poll(crew.hostIds, { timeout: 10_000 }).toEqual([]);
});

test("a conversation opened while its host is asked to let it go opens once the host has answered", async () => {
  const crew = world({ turn: { words: 2, everyMs: 0 } });
  const app = await crew.startApp();
  await crew.play(app);
  const { letGo } = HostClient.prototype;
  let givenUp = false;
  const asked = vi.spyOn(HostClient.prototype, "letGo").mockImplementation(async function (
    this: HostClient,
    ...args
  ) {
    const answer = await letGo.apply(this, args);
    // A refusal is asked again; the yes is what the open below comes in the middle of.
    givenUp = answer;
    if (answer) await delay(200);
    return answer;
  });
  const gone = app.letGo(TASK);
  await expect.poll(() => givenUp, { interval: 1 }).toBe(true);
  const session = await crew.open(app);
  asked.mockRestore();
  const spoken: string[] = [];
  session.subscribe((event) => {
    if (event.type === "assistant_delta") spoken.push(event.text);
  });
  await session.prompt(JSON.stringify({ words: 2, everyMs: 0 }));
  expect(await gone).toBe(true);
  expect(spoken.join("")).toBe("1 2 ");
  expect(existsSync(join(crew.paths.crewmatesDir, TASK, "host", "holder"))).toBe(true);
});

/**
 * The fork's difference map (2026-12-30), row 14: words from outside are
 * replaced in a conversation's own files, so nothing beside them may keep the
 * same words once its host let it go.
 */
test("a conversation its host let go keeps its record alone, and the next one counts from 1", async () => {
  const crew = world({ turn: { words: 20, everyMs: 0 } });
  const app = await crew.startApp();
  await crew.play(app);
  const folder = (...names: string[]) => join(crew.paths.crewmatesDir, TASK, ...names);
  const [record = ""] = readdirSync(folder("sessions"));
  expect(readFileSync(folder("host", "outbox.jsonl"), "utf8")).not.toBe("");

  expect(await app.letGo(TASK)).toBe(true);
  expect(app.holds(TASK)).toBe(false);
  expect(existsSync(folder("host"))).toBe(false);
  expect(existsSync(folder("placed"))).toBe(false);
  expect(readdirSync(folder("sessions"))).toEqual([record]);

  await (await crew.open(app)).prompt(JSON.stringify({ words: 2, everyMs: 0 }));
  const state = JSON.parse(readFileSync(folder("host", "state.json"), "utf8"));
  expect(state.turn).toBe(1);
  expect(app.holds(TASK)).toBe(true);
});

/**
 * docs/fork_account-models.md, "Running work": a conversation "lets go of an
 * account that may no longer run its model, and reopens on one that may". One
 * opened again to hear that its client went is back on the account it left.
 */
test("a conversation the app let go of is not opened again to hear that its client went", async () => {
  const crew = world({ turn: { words: 2, everyMs: 0 } });
  const app = await crew.startApp();
  await crew.play(app);
  const adopted = vi.spyOn(app.scripted.crew, "adopt");
  const session = await crew.open(app);

  session.dispose();
  // Its host lets go only once the app took everything it said.
  expect(await app.letGo(TASK)).toBe(true);
  expect(adopted).not.toHaveBeenCalled();
});

test("a host keeps a conversation that is in a turn, whoever asks for it", async () => {
  const crew = world({ turn: { words: 400, everyMs: 5 } });
  const app = await crew.startApp();
  const played = crew.play(app);
  await expect.poll(() => crew.words(app.run).length).toBeGreaterThan(0);
  const asked = app.letGo(TASK);
  await played;
  // Only once the turn was over, with every word of it heard.
  expect(await asked).toBe(true);
  expect(crew.words(app.run)).toBe(everyWord(400));
});
