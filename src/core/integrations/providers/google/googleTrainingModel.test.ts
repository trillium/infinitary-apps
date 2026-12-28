import { NOTICE_ACCEPTED } from "@shared/integrations";
import { afterEach, expect, it } from "vitest";
import {
  type GoogleWorld,
  googleWorld,
  probeArrived,
} from "../../../../../tests/helpers/googleWorld";
import { allowIntegrationReads } from "../../../../../tests/helpers/integrationApprovals";
import { seedTask } from "../../../tasks/seedTask";
import { GMAIL_MESSAGE_EVENT } from "../..";

/**
 * The captain's answer on the review of OpenCode's free models that train
 * on prompts: "why would we give these models access to those? We should be
 * using them for development only, not reading my email". A task whose
 * crewmate runs on such a model reaches no integration: a call, a row asked
 * ahead, a kept ask the captain's click takes and its hold's look are each
 * refused, and its list names no signed-in account. Driven through the real
 * integrations service and Google binding against the stand-in Google
 * (`tests/helpers/googleStandIn.ts`); the host's model fact is
 * `IntegrationsServiceOptions.training`.
 */

const cleanup: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const run of cleanup.splice(0).reverse()) await run();
});

const ARRIVING = {
  from: "Lena Ortiz <lena@ortiz-studio.com>",
  subject: "Invoice 2214 for the October shoot",
  text: "Hi Ada,\n\nThe invoice for the October shoot is attached. Payment is due by Nov 4.\n\nThanks,\nLena",
  html: "<div>Hi Ada,</div><div>The invoice for the October shoot is attached.</div>",
};
const REASON = "Find the invoice the captain asked about.";
const TRAINS = "runs on a model whose provider may use prompts to train it";

async function signedIn(): Promise<GoogleWorld> {
  const world = await googleWorld(cleanup);
  await world.integrations.signIn("google", NOTICE_ACCEPTED);
  await probeArrived(world);
  allowIntegrationReads(world.integrations);
  return world;
}

const gmailCalls = (world: GoogleWorld) => world.google.calls("gmail").length;

it("refuses a task on a model that trains every call, row asked ahead and hold's look, while a task on another model reads the mail", async () => {
  const world = await signedIn();
  const { google, integrations, reads, training, tasks } = world;
  seedTask(tasks, { id: "task-2", title: "Tidy the README", status: "running" });
  const start = await integrations.look("google", GMAIL_MESSAGE_EVENT.name, null);
  const id = google.deliver(ARRIVING);
  world.clock.now += 61_000;
  training.add("task-2");
  const before = gmailCalls(world);
  const pickle = integrations.forTask("task-2");

  const called = await pickle.call("Google", "read_message", { id }, undefined, REASON);
  expect(called.refused).toBe("refused");
  expect(called.text).toContain(TRAINS);
  expect(called.text).not.toContain(ARRIVING.subject);

  const ahead = await pickle.ahead?.([
    { name: "Google", action: "read_message", input: { id }, reason: REASON },
  ]);
  expect(ahead?.data?.rows).toEqual([
    expect.objectContaining({ state: "refused", why: expect.stringContaining(TRAINS) }),
  ]);
  expect(tasks.get("task-2")?.delivery?.writeAsks ?? []).toEqual([]);

  // A hold's rule hands what arrives to its task, so its look is that task's read.
  await expect(
    integrations.look("google", GMAIL_MESSAGE_EVENT.name, start.cursor, undefined, undefined, {
      kind: "task",
      taskId: "task-2",
    }),
  ).rejects.toThrow(TRAINS);
  expect(gmailCalls(world)).toBe(before);
  expect(reads.holds("task-2")).toBe(false);

  // The same mail reaches a task on a model that does not train, which the ledger then names.
  const crew = await integrations
    .forTask("task-1")
    .call("Google", "read_message", { id }, undefined, REASON);
  expect(crew.refused).toBeUndefined();
  expect(crew.text).toContain(ARRIVING.subject);
  expect(gmailCalls(world)).toBeGreaterThan(before);
  expect(reads.holds("task-1")).toBe(true);
});

it("runs nothing on the captain's click for an ask kept before its task moved to a model that trains", async () => {
  const world = await signedIn();
  const { google, integrations, training, tasks } = world;
  const id = google.deliver(ARRIVING);
  integrations.setRule("google", "read_message", false);
  integrations.setRule("google", "search_mail", false);
  const crew = integrations.forTask("task-1");
  const held = await crew.call("Google", "read_message", { id }, undefined, REASON);
  expect(held.text).toContain("write-answered");
  await crew.ahead?.([
    { name: "Google", action: "search_mail", input: { query: "invoice", max: 5 }, reason: REASON },
  ]);
  const asks = tasks.get("task-1")?.delivery?.writeAsks ?? [];
  const read = asks.find((ask) => ask.kind === "integration" && ask.action === "read_message");
  const search = asks.find((ask) => ask.kind === "integration" && ask.action === "search_mail");
  if (!read || !search) throw new Error("the task's read and its row asked ahead were not kept");

  training.add("task-1");
  const before = gmailCalls(world);
  const sent = await integrations.sendAsk("task-1", read.id, "once");
  expect(sent).toMatchObject({ ok: false, outcome: { kind: "refused" } });
  expect(JSON.stringify(sent.outcome)).toContain(TRAINS);
  expect(JSON.stringify(sent)).not.toContain(ARRIVING.subject);
  const allowed = await integrations.sendAsk("task-1", search.id, "task");
  expect(allowed).toMatchObject({ ok: false, outcome: { kind: "refused" } });
  expect(JSON.stringify(allowed.outcome)).toContain(TRAINS);
  expect(tasks.get("task-1")?.delivery?.integrationAllowances ?? []).toEqual([]);
  expect(gmailCalls(world)).toBe(before);
});

it("names no signed-in account in the list or a show for a task on a model that trains", async () => {
  const { integrations, training } = await signedIn();
  const account = (entry: Record<string, unknown> | undefined) => entry?.account;
  const google = (list: Record<string, unknown>[]) => list.find((entry) => entry.id === "google");
  const crew = integrations.forTask("task-1");
  const signedInAs = account(google(await crew.list()));
  expect(signedInAs).toEqual(expect.any(String));
  expect(account(await crew.show("Google"))).toBe(signedInAs);

  training.add("task-1");
  const listed = google(await crew.list());
  expect(listed).toMatchObject({ name: "Google", connection: expect.any(String) });
  expect(listed).not.toHaveProperty("account");
  expect(await crew.show("Google")).not.toHaveProperty("account");
});
