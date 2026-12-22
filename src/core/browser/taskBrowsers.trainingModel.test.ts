import { expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { type FakePage, flush, harness } from "../../../tests/helpers/taskBrowserStandIn";
import { TASK_BROWSER_COMMAND_MS } from "./crewmateCommands";
import { WebSignIns } from "./webSignIns";

/**
 * The captain's answer on the review of OpenCode's free models that train
 * on prompts: "We should be using them for development only, not reading my
 * email". A task whose crewmate runs on such a model never opens a site the
 * captain kept signed in by its "Use it without asking" rule, nor keeps one
 * its browser got by the rule before the move; only the captain's click on
 * its request card gives it the site (docs/task-browser.md, "Signed-in sites").
 * Real parts: the task browsers and this computer's list
 * of signed-in sites; stand-in: the browser engine (`taskBrowserStandIn`),
 * and the model fact, `TaskBrowsersOptions.training`.
 */

const MAIL = "https://mail.example.com/inbox";
const RULE_USED = "The captain lets tasks use the sign-in kept for mail.example.com";

/** This computer with the captain's mail sign-in kept under "Use it without asking". */
function mailKept(
  training: Set<string>,
  engine: Pick<NonNullable<Parameters<typeof harness>[0]>, "stalls" | "refuseOpen"> = {},
) {
  const signIns = new WebSignIns(scratchDir("infinitary-web-sign-ins-"), () => 1_000);
  signIns.record("mail.example.com", { automatic: true });
  return harness({
    signIns,
    now: () => 1_000,
    training: (taskId) => training.has(taskId),
    ...engine,
  });
}

const lastPage = (h: ReturnType<typeof mailKept>) => h.pages.at(-1) as FakePage;

it("keeps a task on a model that trains out of a site kept with Use it without asking, while a task on another model opens it signed in", async () => {
  const h = mailKept(new Set(["t1"]));

  const pickle = await h.browsers.forTask("t1").navigate({ url: MAIL });
  expect(lastPage(h).opened.kept).toBeUndefined();
  expect(pickle.text).not.toContain(RULE_USED);

  const crew = await h.browsers.forTask("t2").navigate({ url: MAIL });
  expect(lastPage(h).opened.kept).toBe(true);
  expect(crew.text).toContain(RULE_USED);
  expect(h.notes).toContain(
    "t2: used your sign-in at mail.example.com, as your rule for it allows",
  );
  expect(h.notes.filter((note) => note.startsWith("t1: used your sign-in"))).toEqual([]);
});

it("gives a task on a model that trains the site only on the captain's click, and by the rule once it moves to another model", async () => {
  const training = new Set(["t1", "t2"]);
  const h = mailKept(training);

  const asking = h.browsers.forTask("t1");
  await asking.navigate({ url: MAIL });
  const handle = { session: h.browsers.session, generation: 1 };
  expect(
    await h.browsers.requestHelp("t1", {
      site: "mail.example.com",
      reason: "The inbox needs your sign-in",
      after: "read the newest message",
    }),
  ).toEqual({ ok: true, handle });
  expect(h.browsers.savedSignInFor("t1", "mail.example.com")).toMatchObject({
    site: "mail.example.com",
  });
  expect(await h.browsers.grantSavedSignIn("t1", handle)).toEqual({ ok: true });
  expect(lastPage(h).opened.kept).toBe(true);
  // The site the captain's click gave stays through the crewmate's next command.
  await asking.navigate({ url: MAIL });
  expect(lastPage(h).opened.kept).toBe(true);

  // The same browser, its crewmate moved to a model that does not train: the rule applies at its next open.
  const moving = h.browsers.forTask("t2");
  await moving.navigate({ url: MAIL });
  expect(lastPage(h).opened.kept).toBeUndefined();
  training.delete("t2");
  expect((await moving.navigate({ url: MAIL })).text).toContain(RULE_USED);
  expect(lastPage(h).opened.kept).toBe(true);
});

it("takes back a site a browser got by the rule once its task moves to a model that trains, before even its page list, and gives it again after it moves off", async () => {
  const training = new Set<string>();
  const h = mailKept(training);
  const browser = h.browsers.forTask("t1");

  expect((await browser.navigate({ url: MAIL })).text).toContain(RULE_USED);
  const signedIn = lastPage(h);
  expect(signedIn.opened.kept).toBe(true);
  signedIn.pageTitle = "Inbox (3) - someone@example.com";

  // Its crewmate moves to a model that trains; the browser stays open in the kept profile.
  training.add("t1");
  const list = await browser.pages();
  expect(list.text).not.toContain("someone@example.com");
  expect(lastPage(h)).not.toBe(signedIn);
  expect(lastPage(h).opened.kept).toBeUndefined();
  const again = await browser.navigate({ url: MAIL });
  expect(again.text).toContain("This task may not use the captain's sign-ins at mail.example.com");
  expect(lastPage(h).opened.kept).toBeUndefined();

  training.delete("t1");
  expect((await browser.navigate({ url: MAIL })).text).toContain(RULE_USED);
  expect(lastPage(h).opened.kept).toBe(true);
});

it("gives a fresh browser none of the sites its last one got by the rule while its task runs on a model that trains", async () => {
  const training = new Set<string>();
  const h = mailKept(training);
  const browser = h.browsers.forTask("t1");

  expect((await browser.navigate({ url: MAIL })).text).toContain(RULE_USED);
  await browser.close();
  training.add("t1");
  const fresh = await browser.navigate({ url: MAIL });
  expect(lastPage(h).opened.kept).toBeUndefined();
  expect(fresh.text).not.toContain(RULE_USED);
});

// The 30-second bound every browser command answers within (docs/task-browser.md).
it("answers within the command's bound when its browser cannot leave the kept profile, and the command reads nothing", async () => {
  const training = new Set<string>();
  let stalls = false;
  const h = mailKept(training, { stalls: () => stalls });
  const browser = h.browsers.forTask("t1");

  expect((await browser.navigate({ url: MAIL })).text).toContain(RULE_USED);
  lastPage(h).pageTitle = "Inbox (3) - someone@example.com";

  // Its crewmate moves to a model that trains, and the page it reopens on never finishes loading.
  training.add("t1");
  stalls = true;
  const look = browser.inspect({});
  await flush();
  h.fire(TASK_BROWSER_COMMAND_MS);
  const answer = await look;
  expect(answer.text).toContain("The browser did not leave the kept profile within 30 seconds.");
  expect(answer.text).not.toContain("someone@example.com");
  expect(lastPage(h).opened.kept).toBeUndefined();
  expect((await browser.pages()).text).not.toContain("someone@example.com");
});

it("reads nothing of a signed-in page its browser could not reopen out of the kept profile, and reopens it at a later command", async () => {
  const training = new Set<string>();
  let refuseOpen = false;
  const h = mailKept(training, { refuseOpen: () => refuseOpen });
  const browser = h.browsers.forTask("t1");

  expect((await browser.navigate({ url: MAIL })).text).toContain(RULE_USED);
  const signedIn = lastPage(h);
  signedIn.pageTitle = "Inbox (3) - someone@example.com";

  // Its crewmate moves to a model that trains, and the page it reopens on cannot open.
  training.add("t1");
  refuseOpen = true;
  const look = await browser.inspect({});
  expect(look.text).toContain("The browser could not reopen its page out of the kept profile");
  expect(look.text).not.toContain("someone@example.com");
  expect((await browser.pages()).text).not.toContain("someone@example.com");
  expect(lastPage(h)).toBe(signedIn);

  refuseOpen = false;
  expect((await browser.pages()).text).not.toContain("someone@example.com");
  expect(lastPage(h)).not.toBe(signedIn);
  expect(lastPage(h).opened.kept).toBeUndefined();
});
