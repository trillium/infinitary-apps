import { type ChildProcess, fork } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import type { Said, Told } from "../../../tests/helpers/fork_otherStoreProcess";
import { bundleNodeProcess } from "../../../tests/helpers/recordProcessBundle";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import {
  acquireSessionLease,
  resetStoreLeasesForTest,
  runExclusiveStoreTask,
  tryExclusiveStoreTask,
} from "./claudeStoreLease";
import { across, SharedStores, shareStores } from "./fork_sharedStores";

/**
 * The fork's hot swap plan (2026-12-30), part 6: "the Claude store's guard over
 * its refresh token holds across the app and the host, and no token is handed
 * between them". A refresh token is single use, so a renewal beside a live
 * client, or beside another renewal, signs the account out. Two real processes
 * hold one store here, as the app and a crew host do.
 */

let entry = "";
beforeAll(async () => {
  entry = await bundleNodeProcess("tests/helpers/fork_otherStoreProcess.ts");
}, 60_000);

const others: ChildProcess[] = [];
let root = "";
let store = "";
beforeEach(() => {
  root = join(scratchDir("infinitary-shared-stores-"), "claude-store-leases");
  store = scratchDir("infinitary-claude-store-");
  resetStoreLeasesForTest();
  shareStores(new SharedStores(root));
});
afterEach(() => {
  shareStores(undefined);
  for (const other of others.splice(0)) other.kill("SIGKILL");
});

function otherProcess() {
  const child = fork(entry, [root], { stdio: ["ignore", "inherit", "inherit", "ipc"] });
  others.push(child);
  return {
    child,
    ask: async (told: Told): Promise<Said> => {
      const said = once(child, "message");
      child.send(told);
      return (await said)[0] as Said;
    },
  };
}

/** Whether `promise` is still waiting after two looks of a waiter at the other process's marks. */
const waits = (promise: Promise<unknown>) =>
  Promise.race([
    promise.then(() => false),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 120)),
  ]);

test("a renewal here gives way to a client the other process runs, and runs once that client is gone", async () => {
  const other = otherProcess();
  expect(await other.ask({ take: "session", store })).toEqual({ has: "session" });
  let renewed = 0;
  const renew = () => tryExclusiveStoreTask(store, async () => (renewed += 1));
  expect(await renew()).toEqual({ ran: false, refusal: "session_active" });
  expect(renewed).toBe(0);

  await other.ask({ letGo: true });
  // Its mark leaves the disk a moment after its client let go.
  await expect.poll(renew).toEqual({ ran: true, value: 1 });
});

test("a client here waits until the other process's renewal is over, and a second renewal is refused", async () => {
  const other = otherProcess();
  expect(await other.ask({ take: "renewal", store })).toEqual({ has: "renewal" });
  const client = acquireSessionLease(store);
  expect(await waits(client)).toBe(true);
  let listed = false;
  const list = across.read(
    store,
    async () => (listed = true),
    () => new Error("the store is being rewritten"),
  );
  await expect(list).rejects.toThrow("the store is being rewritten");
  expect(listed).toBe(false);

  await other.ask({ letGo: true });
  const release = await client;
  // The other process reads this one's client as this one read its renewal.
  expect(await other.ask({ take: "renewal", store })).toEqual({ refused: "session_active" });
  release();
  await expect.poll(() => other.ask({ take: "renewal", store })).toEqual({ has: "renewal" });
  expect(await tryExclusiveStoreTask(store, async () => {})).toEqual({
    ran: false,
    refusal: "store_busy",
  });
});

test("a sign-in waits for the other process's sign-in alone, never for its clients", async () => {
  const signingIn = otherProcess();
  const client = otherProcess();
  expect(await client.ask({ take: "session", store })).toEqual({ has: "session" });
  expect(await signingIn.ask({ take: "sign-in", store })).toEqual({ has: "sign-in" });
  const mine = runExclusiveStoreTask(store, async () => "signed in");
  expect(await waits(mine)).toBe(true);
  await signingIn.ask({ letGo: true });
  expect(await mine).toBe("signed in");
});

test("what a process held when it was killed holds nothing up, and another account's store was never held", async () => {
  const other = otherProcess();
  expect(await other.ask({ take: "renewal", store })).toEqual({ has: "renewal" });
  const second = scratchDir("infinitary-claude-store-second-");
  expect(await tryExclusiveStoreTask(second, async () => "free")).toEqual({
    ran: true,
    value: "free",
  });
  const gone = once(other.child, "exit");
  other.child.kill("SIGKILL");
  await gone;
  expect(await tryExclusiveStoreTask(store, async () => "renewed")).toEqual({
    ran: true,
    value: "renewed",
  });
});
