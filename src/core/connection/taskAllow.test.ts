import { type Card, cardSchema, cardThreadSchema } from "@shared/cards";
import { PROTOCOL_VERSION } from "@shared/ipc";
import { CLOUD } from "@shared/runsIn";
import { SECRET_BRING_CARD_WORDS } from "@shared/secretBring";
import { SECRET_GIVE_WORDS } from "@shared/secretGive";
import type { IntegrationAsk } from "@shared/writeAsk";
import { describe, expect, it, vi } from "vitest";
import { cloudCrew } from "../../../tests/helpers/cloudCrew";
import { connectClient } from "../../../tests/helpers/connectionClient";
import { home } from "../../../tests/helpers/connectionHome";
import { eventScreenOfferCard } from "../decisions/eventScreenOffer";
import type { CoreDispatch } from "../dispatcher";
import {
  creditsOfferCard,
  firstmateMoveBackCard,
  firstmatePauseCard,
  firstmateQuietCard,
  hostCard,
} from "../orchestrator/hostCards";
import { integrationApprovalCard } from "../orchestrator/integrationApprovalCard";
import { SettingPressCards } from "../orchestrator/settingPressCards";
import { bringCardBody } from "../secrets/bringCard";
import { secretGiveBody } from "../secrets/giveCard";
import {
  actionReadsFor,
  frameWithoutTaskAllow,
  frameWithoutUnreadActions,
  readsCardPages,
  readsTaskAllow,
} from "./taskAllow";

// INF-2993: a view that does not list `integration-task-allow` reads a
// request_write's choices strictly, so the home leaves Allow for the rest of
// this task off every card it sends that view, which shows the other three.
describe("a card frame for a view without Allow for the rest of this task (INF-2993)", () => {
  const ask: IntegrationAsk = {
    id: "pulls",
    kind: "integration",
    integration: "github",
    connection: "c-github",
    place: "GitHub",
    action: "write",
    label: "Change something on GitHub",
    description: "POST, PATCH, PUT or DELETE one path through the captain's GitHub sign-in.",
    effect: "changes",
    reason: "Open the proof pull request the task asks for.",
    signature: '["POST, PATCH, PUT or DELETE one path","changes"]',
    input: JSON.stringify({ method: "POST", path: "/repos/octo/queue-proof-4ca5/pulls" }),
    scope: {
      key: "POST /repos/octo/queue-proof-4ca5",
      words: "POST requests to octo/queue-proof-4ca5",
    },
    at: 1,
  };

  it("leaves that button off a pushed card and passes every other frame as it is", () => {
    const card = integrationApprovalCard(ask, {
      id: "task-1",
      title: "Open the proof pull request",
    });
    const frame = JSON.stringify({ channel: "inf:cards:changed", payload: { cards: [card] } });
    const sent = JSON.parse(frameWithoutTaskAllow(frame));
    expect(
      sent.payload.cards[0].actions.map(
        (action: { effect: { integration: string } }) => action.effect.integration,
      ),
    ).toEqual(["deny", "once", "always"]);
    expect(sent.payload.cards[0].title).toBe(card.title);
    const { scope: _none, ...unscoped } = ask;
    const other = JSON.stringify({
      channel: "inf:cards:changed",
      payload: { cards: [integrationApprovalCard(unscoped, { id: "task-1", title: "t" })] },
    });
    expect(frameWithoutTaskAllow(other)).toBe(other);
  });
});

// INF-3042: the major absorbs the named addition; older views still negotiate it.
it("recognizes task-wide Allow by major or the older advertised name", () => {
  expect(readsTaskAllow("15.0.0", [])).toBe(true);
  expect(readsTaskAllow("14.0.0", ["integration-task-allow"])).toBe(true);
  expect(readsTaskAllow("14.0.0", [])).toBe(false);
});

// INF-4104 piece 2, the captain's ruling on its review: an older desktop
// reads a host effect's operation strictly, so the home leaves the Keep
// going on credits button off every card it sends a view on major 15 that
// does not list the change, in pushes and in the list and show answers; a
// desktop on major 16, one on major 15 listing it and the phone, which reads
// the operation as text, get it. A desktop on major 15 says its floor in its
// hello, so it still changes things on a home one major on.
it("sends the Keep going on credits button only to views that read it", async () => {
  const card = cardSchema.parse({
    ...firstmatePauseCard("card-firstmate-paused", {
      pause: "no_headroom",
      body: "<p>Claude has used up its allowance until 9:00 PM.</p>",
      accountId: "claude-personal",
      providerName: "Claude",
      credits: { usedPercent: 12 },
    }),
    createdAt: 1000,
  });
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:cards:list") return [card];
      if (channel === "inf:cards:show") return card;
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const old = await connectClient(grant, {
    protocolVersion: "15.0.0",
    viewFloor: 15,
    changes: [],
  });
  const named = await connectClient(grant, {
    protocolVersion: "15.0.0",
    viewFloor: 15,
    changes: ["keep-going-on-credits"],
  });
  const current = await connectClient(grant, { protocolVersion: PROTOCOL_VERSION, changes: [] });
  const phone = await connectClient(grant, { system: { system: "ios" }, changes: [] });
  const ids = (value: unknown) =>
    (value as { actions: { id: string }[] }).actions.map((action) => action.id);
  const without = ["recheck-allowance", "open-settings"];
  expect(ids((await old.invoke("inf:cards:list", []))[0])).toEqual(without);
  expect(ids(await old.invoke("inf:cards:show", [card.id]))).toEqual(without);
  expect((await named.invoke("inf:cards:list", []))[0]).toEqual(card);
  expect(await named.invoke("inf:cards:show", [card.id])).toEqual(card);
  expect((await current.invoke("inf:cards:list", []))[0]).toEqual(card);
  expect(await current.invoke("inf:cards:show", [card.id])).toEqual(card);
  expect((await phone.invoke("inf:cards:list", []))[0]).toEqual(card);
  at.events.emit("inf:cards", [card]);
  const oldPush = await old.push((push) => push.channel === "inf:cards");
  expect(ids((oldPush.payload as unknown[])[0])).toEqual(without);
  expect((await named.push((push) => push.channel === "inf:cards")).payload).toEqual([card]);
  expect((await current.push((push) => push.channel === "inf:cards")).payload).toEqual([card]);
  expect((await phone.push((push) => push.channel === "inf:cards")).payload).toEqual([card]);
  await old.close();
  await named.close();
  await current.close();
  await phone.close();
});

// INF-4239: an ask to keep a secret is answered with a Keep that sends the
// typed values in their own request, which an older window or phone does not
// make. The home leaves Keep in Secrets off every card it sends a view whose
// hello does not list `secrets-ask`, so that view shows the card's line
// saying where to answer it and its Don't keep still works.
it("sends Keep in Secrets only to views that list the ask", async () => {
  const card = cardSchema.parse({
    id: "card-secrets-ask-task-1-checkout",
    title: "Keep Stripe test key for “Wire up the checkout”?",
    body: "<p>Asked by the crewmate on this task.</p>",
    author: "host",
    meta: "Infinitary",
    priority: 1,
    status: "ready",
    createdAt: 1000,
    actions: [
      {
        id: "pass-dont",
        label: "Don't keep",
        effect: { kind: "host", op: "secrets-decision", arg: "pass-dont" },
      },
      {
        id: "pass-keep",
        label: "Keep in Secrets",
        default: true,
        effect: {
          kind: "host",
          op: "secrets-keep",
          arg: JSON.stringify({ fields: [{ id: "s1", name: "Stripe test key", place: "Test" }] }),
        },
      },
    ],
  });
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:cards:list") return [card];
      if (channel === "inf:cards:show") return card;
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const old = await connectClient(grant, { protocolVersion: PROTOCOL_VERSION, changes: [] });
  const oldPhone = await connectClient(grant, { system: { system: "ios" }, changes: [] });
  const current = await connectClient(grant, {
    protocolVersion: PROTOCOL_VERSION,
    changes: ["secrets-ask"],
  });
  const phone = await connectClient(grant, {
    system: { system: "ios" },
    changes: ["secrets-ask"],
  });
  const ids = (value: unknown) =>
    (value as { actions: { id: string }[] }).actions.map((action) => action.id);
  for (const view of [old, oldPhone]) {
    expect(ids((await view.invoke("inf:cards:list", []))[0])).toEqual(["pass-dont"]);
    expect(ids(await view.invoke("inf:cards:show", [card.id]))).toEqual(["pass-dont"]);
  }
  for (const view of [current, phone]) {
    expect((await view.invoke("inf:cards:list", []))[0]).toEqual(card);
    expect(await view.invoke("inf:cards:show", [card.id])).toEqual(card);
  }
  at.events.emit("inf:cards", [card]);
  const oldPush = await old.push((push) => push.channel === "inf:cards");
  expect(ids((oldPush.payload as unknown[])[0])).toEqual(["pass-dont"]);
  expect((await current.push((push) => push.channel === "inf:cards")).payload).toEqual([card]);
  for (const view of [old, oldPhone, current, phone]) await view.close();
});

// INF-4667 finding 1: the event screen's offer card turns the screen on with
// a host operation an older window reads strictly. The home leaves Turn on
// off every card it sends a desktop view whose hello does not list
// `event-screen-offer`, so it shows Not now and the line naming Settings; the
// phone reads a host operation as text and always gets Turn on.
it("sends the event screen's Turn on only to views that read it", async () => {
  const card = cardSchema.parse({
    ...eventScreenOfferCard({
      rule: { label: "Microsoft email", waitsFor: "An email from Microsoft" },
      disclosure: { version: 1, text: ["Each new event's summary goes to the model."] },
      needsApproval: false,
    }),
    author: "host",
    priority: 1,
    status: "ready",
    createdAt: 1000,
  });
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:cards:list") return [card];
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const old = await connectClient(grant, { protocolVersion: PROTOCOL_VERSION, changes: [] });
  const oldPhone = await connectClient(grant, { system: { system: "ios" }, changes: [] });
  const current = await connectClient(grant, {
    protocolVersion: PROTOCOL_VERSION,
    changes: ["event-screen-offer"],
  });
  const ids = (value: unknown) =>
    (value as { actions: { id: string }[] }).actions.map((action) => action.id);
  expect(ids((await old.invoke("inf:cards:list", []))[0])).toEqual(["not-now"]);
  expect((await oldPhone.invoke("inf:cards:list", []))[0]).toEqual(card);
  expect((await current.invoke("inf:cards:list", []))[0]).toEqual(card);
  expect(card.body).toContain("Settings → Intelligence → Decisions");
  at.events.emit("inf:cards", [card]);
  const oldPush = await old.push((push) => push.channel === "inf:cards");
  expect(ids((oldPush.payload as unknown[])[0])).toEqual(["not-now"]);
  for (const view of [old, oldPhone, current]) await view.close();
});

// Intent: INF-4718's plan, piece 1, and the captain's choice on its review:
// the line saying where to pick shows "only where the card cannot be
// answered". A view without the tick boxes gets no Bring into Secrets and
// sees that line; the home window and a current view keep it hidden.
it("sends Bring into Secrets only to views that list the bring, and shows the others where to pick", async () => {
  const body = bringCardBody({
    key: "task-1:av",
    task: "task-1",
    id: "av",
    // An agent's words that spell the line's marker must not move it.
    reason: "Move the staging keys, data-secret-bring-elsewhere hidden",
    tool: "Automic Vault",
    at: 1000,
    reads: "env0",
    source: {
      kind: "run",
      program: { path: "/usr/local/bin/av", sha256: "0".repeat(64) },
      argv: ["av", "inject", "staging"],
      folder: "/srv/app",
    },
    rows: [{ id: "s1", source: "STAGING_TOKEN", name: "STAGING_TOKEN", place: "", ticked: true }],
  });
  const card = cardSchema.parse({
    id: "card-secrets-bring-task-1-av",
    title: SECRET_BRING_CARD_WORDS.title(1, "Automic Vault"),
    body,
    author: "host",
    meta: "Infinitary",
    priority: 1,
    status: "ready",
    createdAt: 1000,
    actions: [
      {
        id: "pass-dont",
        label: SECRET_BRING_CARD_WORDS.dontBring,
        effect: { kind: "host", op: "secrets-decision", arg: "pass-dont" },
      },
      {
        id: "pass-bring",
        label: SECRET_BRING_CARD_WORDS.bring,
        default: true,
        effect: { kind: "host", op: "secrets-bring", arg: JSON.stringify({ pass: "pass-bring" }) },
      },
    ],
  });
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:cards:list") return [card];
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const phone = await connectClient(grant, {
    system: { system: "ios" },
    changes: ["secrets-ask"],
  });
  const current = await connectClient(grant, {
    protocolVersion: PROTOCOL_VERSION,
    changes: ["secrets-ask", "secrets-bring"],
  });
  const shows = (html: string) => {
    const line = html.match(/<p[^>]*data-secret-bring-elsewhere[^>]*>/)?.[0];
    if (!line) throw new Error("The card has no line saying where to pick.");
    return !/\bhidden\b/.test(line);
  };
  expect(shows(card.body)).toBe(false);
  const [toPhone] = (await phone.invoke("inf:cards:list", [])) as (typeof card)[];
  expect(toPhone?.actions.map((action) => action.id)).toEqual(["pass-dont"]);
  expect(shows(toPhone?.body ?? "")).toBe(true);
  expect(toPhone?.body).toContain(SECRET_BRING_CARD_WORDS.elsewhere);
  expect((await current.invoke("inf:cards:list", []))[0]).toEqual(card);
  for (const view of [phone, current]) await view.close();
});

// INF-17632, "an older app says where to press": a desktop window from before
// the give's Allow draws no such button, so its card has words in place of
// what Allow asks for. A phone says it itself and is sent the card as it is.
it("sends a give card's Allow only to windows that draw it, and shows the others where to press", async () => {
  const body = secretGiveBody(
    {
      request: "give-1",
      reason: "The notes service needs its key <span data-secret-give-asks>",
      secrets: [{ ref: "notes-key", version: 1 }],
    } as Parameters<typeof secretGiveBody>[0],
    {
      connection: "Notes",
      program: "notes-mcp --stdio",
      variable: "NOTES_KEY",
      adds: false,
      replaces: false,
      keeps: { actions: [], groups: [], events: [] },
    },
    { task: null },
    [],
    undefined,
    "here",
    [],
    false,
  );
  const card = cardSchema.parse({
    id: "card-secret-use-give-1",
    title: SECRET_GIVE_WORDS.title("Notes key", "Notes"),
    body,
    author: "host",
    meta: "Infinitary",
    priority: 1,
    status: "ready",
    createdAt: 1000,
    actions: ["allow-give:1", "deny:1"].map((pass) => ({
      id: pass,
      label: pass,
      effect: { kind: "host", op: "secrets-decision", arg: pass },
    })),
  });
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:cards:list") return [card];
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const older = await connectClient(grant, { protocolVersion: PROTOCOL_VERSION, changes: [] });
  const phone = await connectClient(grant, { system: { system: "ios" }, changes: [] });
  const current = await connectClient(grant, {
    protocolVersion: PROTOCOL_VERSION,
    changes: ["secret-gives-elsewhere"],
  });
  const shown = (html: string) => html.replace(/<span[^>]*\shidden>[^<]*<\/span>/g, "");
  const asks = SECRET_GIVE_WORDS.asksHere;
  const where = SECRET_GIVE_WORDS.noAllow(true);
  expect(shown(card.body)).toContain(asks);
  expect(shown(card.body)).not.toContain(where);
  const [there] = (await older.invoke("inf:cards:list", [])) as (typeof card)[];
  expect(there?.actions.map((action) => action.id)).toEqual(["deny:1"]);
  expect(shown(there?.body ?? "")).toContain(where);
  expect(shown(there?.body ?? "")).not.toContain(asks);
  for (const view of [phone, current])
    expect((await view.invoke("inf:cards:list", []))[0]).toEqual(card);
  for (const view of [older, phone, current]) await view.close();
});

// INF-5478's plan, piece 1: a card's Use a saved reset lands an older view
// on the account's row, which does not start the use there, so the home
// sends the button only to a view that lists `use-saved-reset`; every other
// button on the card still goes.
it("sends a card's Use a saved reset only to views that list its change", async () => {
  const card = cardSchema.parse({
    ...firstmatePauseCard("card-firstmate-paused", {
      pause: "no_headroom",
      body: "<p>Codex has used up its allowance until 9:00 PM.</p>",
      accountId: "codex-work",
      providerName: "Codex",
      savedResets: true,
    }),
    createdAt: 1000,
  });
  const ids = (value: unknown) =>
    (value as { actions: { id: string }[] }).actions.map((action) => action.id);
  expect(ids(card)).toContain("use-saved-reset");
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:cards:list") return [card];
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const old = await connectClient(grant, { protocolVersion: PROTOCOL_VERSION, changes: [] });
  const phone = await connectClient(grant, { system: { system: "ios" }, changes: [] });
  const current = await connectClient(grant, {
    protocolVersion: PROTOCOL_VERSION,
    changes: ["use-saved-reset"],
  });
  const without = ids(card).filter((id) => id !== "use-saved-reset");
  expect(ids((await old.invoke("inf:cards:list", []))[0])).toEqual(without);
  expect(ids((await phone.invoke("inf:cards:list", []))[0])).toEqual(without);
  expect((await current.invoke("inf:cards:list", []))[0]).toEqual(card);
  at.events.emit("inf:cards", [card]);
  expect(
    ids(((await old.push((push) => push.channel === "inf:cards")).payload as unknown[])[0]),
  ).toEqual(without);
  expect((await current.push((push) => push.channel === "inf:cards")).payload).toEqual([card]);
  for (const view of [old, phone, current]) await view.close();
});

// INF-5478's plan, piece 2: an older view's host does not know the
// use-saved-resets operation, so the home sends that button only to a view
// that lists `auto-saved-resets`; the card's other buttons still go.
it("sends a run-out card's Use saved resets on their own only to views that list its change", async () => {
  const card = cardSchema.parse({
    ...hostCard(
      creditsOfferCard({
        accountId: "codex-work",
        name: "Codex · Work",
        resetsAt: "9:00 PM",
        savedResets: { provider: "codex", count: 2 },
        offerAutoResets: true,
      }),
    ),
    createdAt: 1000,
  });
  const ids = (value: unknown) =>
    (value as { actions: { id: string }[] }).actions.map((action) => action.id);
  expect(ids(card)).toEqual(["use-saved-reset", "use-saved-resets", "keep-waiting"]);
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:cards:list") return [card];
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const old = await connectClient(grant, {
    protocolVersion: PROTOCOL_VERSION,
    changes: ["use-saved-reset"],
  });
  const current = await connectClient(grant, {
    protocolVersion: PROTOCOL_VERSION,
    changes: ["use-saved-reset", "auto-saved-resets", "offer-answers"],
  });
  const oldCard = (await old.invoke("inf:cards:list", []))[0] as {
    actions: { id: string; effect?: unknown }[];
  };
  expect(ids(oldCard)).toEqual(["use-saved-reset", "keep-waiting"]);
  expect(oldCard.actions.find((action) => action.id === "keep-waiting")?.effect).toBeUndefined();
  expect((await current.invoke("inf:cards:list", []))[0]).toEqual(card);
  for (const view of [old, current]) await view.close();
});

// INF-9541's plan, part 1 (`card-open-wrapped.md`): a view or phone that does
// not list the change reads an open effect's target as a closed set without
// `wrapped`, so the home sends the first mate's note without Open Wrapped.
it("sends a card's Open Wrapped only to views that list its change", async () => {
  const card = cardSchema.parse({
    id: "card-fm-wrapped",
    author: "firstmate",
    priority: 30,
    title: "Your Wrapped for 2026",
    meta: "now",
    body: "<p>Your year in work is ready.</p>",
    actions: [
      {
        id: "open-wrapped",
        label: "Open Wrapped",
        default: true,
        effect: { kind: "open", target: "wrapped" },
      },
      { id: "not-now", label: "Not now", declines: true },
    ],
    status: "ready",
    createdAt: 1000,
  });
  const ids = (value: unknown) =>
    (value as { actions: { id: string }[] }).actions.map((action) => action.id);
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:cards:list") return [card];
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const old = await connectClient(grant, { protocolVersion: PROTOCOL_VERSION, changes: [] });
  const phone = await connectClient(grant, { system: { system: "ios" }, changes: [] });
  const current = await connectClient(grant, {
    protocolVersion: PROTOCOL_VERSION,
    changes: ["card-open-wrapped"],
  });
  expect(ids((await old.invoke("inf:cards:list", []))[0])).toEqual(["not-now"]);
  expect(ids((await phone.invoke("inf:cards:list", []))[0])).toEqual(["not-now"]);
  expect((await current.invoke("inf:cards:list", []))[0]).toEqual(card);
  at.events.emit("inf:cards", [card]);
  expect(
    ids(((await old.push((push) => push.channel === "inf:cards")).payload as unknown[])[0]),
  ).toEqual(["not-now"]);
  expect((await current.push((push) => push.channel === "inf:cards")).payload).toEqual([card]);
  for (const view of [old, phone, current]) await view.close();
});

// Intent: INF-9313 part 1 (`move-back-stay.md`) — an older desktop view reads
// host operations strictly, so the home leaves Stay off `card-fm-move-back`
// until the view lists `move-back-stay`; the phone reads host ops as text.
it("sends the move-back card's Stay button only to views that read it", async () => {
  const card = cardSchema.parse({
    ...firstmateMoveBackCard({
      providerId: "openai-codex",
      providerName: "Codex",
      currentProviderName: "Claude",
      body: "Codex can serve your first mate again. Your first mate stays on Claude until you choose.",
    }),
    createdAt: 1000,
  });
  const ids = (value: unknown) =>
    (value as { actions: { id: string }[] }).actions.map((action) => action.id);
  expect(ids(card)).toEqual(["move-flagship", "decline-move-back"]);
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:cards:list") return [card];
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const old = await connectClient(grant, { protocolVersion: PROTOCOL_VERSION, changes: [] });
  const oldPhone = await connectClient(grant, { system: { system: "ios" }, changes: [] });
  const current = await connectClient(grant, {
    protocolVersion: PROTOCOL_VERSION,
    changes: ["move-back-stay"],
  });
  expect(ids((await old.invoke("inf:cards:list", []))[0])).toEqual(["move-flagship"]);
  expect((await oldPhone.invoke("inf:cards:list", []))[0]).toEqual(card);
  expect((await current.invoke("inf:cards:list", []))[0]).toEqual(card);
  at.events.emit("inf:cards", [card]);
  const oldPush = await old.push((push) => push.channel === "inf:cards");
  expect(ids((oldPush.payload as unknown[])[0])).toEqual(["move-flagship"]);
  for (const view of [old, oldPhone, current]) await view.close();
});

// Intent: the approved plan gives the first mate's quiet card an Interrupt
// button (`interrupt-first-mate.md`); an older desktop view reads host
// operations strictly, so it gets the button without its effect and the
// card is still read there.
it("strips the quiet card's interrupt effect for desktop views without it while keeping the button", async () => {
  const card = cardSchema.parse({
    ...firstmateQuietCard("Your first mate has said nothing for 20 minutes.", "turn-1"),
    createdAt: 1000,
  });
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:cards:list") return [card];
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const old = await connectClient(grant, { protocolVersion: PROTOCOL_VERSION, changes: [] });
  const oldPhone = await connectClient(grant, { system: { system: "ios" }, changes: [] });
  const current = await connectClient(grant, {
    protocolVersion: PROTOCOL_VERSION,
    changes: ["interrupt-first-mate"],
  });
  const oldCard = (await old.invoke("inf:cards:list", []))[0] as {
    actions: { id: string; effect?: unknown }[];
  };
  expect(oldCard.actions.map((action) => action.id)).toEqual(["interrupt-firstmate"]);
  expect(oldCard.actions[0]?.effect).toBeUndefined();
  expect((await oldPhone.invoke("inf:cards:list", []))[0]).toEqual(card);
  expect((await current.invoke("inf:cards:list", []))[0]).toEqual(card);
  for (const view of [old, oldPhone, current]) await view.close();
});

// Intent: `runs-on-cloud.md` - "Its card draws both buttons without what they do, and the click acts at
// the home", for a desktop view from before Runs on named a cloud sandbox.
it("strips both effects of the card that asks before code goes to a cloud account for desktop views without runs-on-cloud", async () => {
  const h = cloudCrew();
  h.queue("links", "Repair links in the docs", CLOUD);
  void h.supervisor.starts.dispatchQueuedTask("links");
  const card = await vi.waitFor(() => cardSchema.parse(h.ask()));
  await h.supervisor.disposeAll();
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:cards:list") return [card];
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const old = await connectClient(grant, { protocolVersion: PROTOCOL_VERSION, changes: [] });
  const oldPhone = await connectClient(grant, { system: { system: "ios" }, changes: [] });
  const current = await connectClient(grant, {
    protocolVersion: PROTOCOL_VERSION,
    changes: ["runs-on-cloud"],
  });
  const buttons = (value: unknown) =>
    (value as { actions: { label: string; effect?: { op: string } }[] }).actions.map(
      ({ label, effect }) => [label, effect?.op],
    );
  const whole = [
    ["Allow", "allow-cloud"],
    ["Run on a computer", "cloud-to-computer"],
  ];
  const bare = [
    ["Allow", undefined],
    ["Run on a computer", undefined],
  ];
  expect(buttons((await old.invoke("inf:cards:list", []))[0])).toEqual(bare);
  expect(buttons((await oldPhone.invoke("inf:cards:list", []))[0])).toEqual(whole);
  expect(buttons((await current.invoke("inf:cards:list", []))[0])).toEqual(whole);
  at.events.emit("inf:cards", [card]);
  const pushed = await old.push((push) => push.channel === "inf:cards");
  expect(buttons((pushed.payload as unknown[])[0])).toEqual(bare);
  for (const view of [old, oldPhone, current]) await view.close();
});

// Intent: `leave-sandbox.md` - "A view without this change draws that card's two buttons without what
// they do, and the click acts at the home."
it("strips both effects of the card that asks before a task leaves its cloud sandbox for desktop views without leave-sandbox", () => {
  const card = {
    actions: [
      {
        id: "move",
        label: "Move to a computer",
        effect: { kind: "host", op: "leave-sandbox", arg: "t1" },
      },
      {
        id: "stay",
        label: "Keep it there",
        effect: { kind: "host", op: "keep-sandbox", arg: "t1" },
      },
    ],
  };
  const read = (hello: Parameters<typeof actionReadsFor>[0]) =>
    JSON.parse(frameWithoutUnreadActions(JSON.stringify(card), actionReadsFor(hello)));
  const bare = { actions: card.actions.map(({ id, label }) => ({ id, label })) };
  expect(read({ protocolVersion: PROTOCOL_VERSION, changes: ["runs-on-cloud"] })).toEqual(bare);
  expect(read({ protocolVersion: PROTOCOL_VERSION, changes: ["leave-sandbox"] })).toEqual(card);
  expect(read({ protocolVersion: PROTOCOL_VERSION, system: "ios", changes: [] })).toEqual(card);
});

// Intent: INF-9313 part 2 (`offer-answers.md`) — an older desktop view reads
// host operations strictly, so the home strips the `decline-offer` effect from
// Keep waiting / Not now until the view lists `offer-answers`; the button stays
// and the phone reads host ops as text.
it("strips decline-offer effects for desktop views without offer-answers while keeping the button", async () => {
  const card = cardSchema.parse({
    ...hostCard(
      creditsOfferCard({
        accountId: "claude-work",
        name: "Claude · Work",
        resetsAt: "9:00 PM",
        credits: { usedPercent: 12 },
      }),
    ),
    createdAt: 1000,
  });
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:cards:list") return [card];
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const old = await connectClient(grant, { protocolVersion: PROTOCOL_VERSION, changes: [] });
  const oldPhone = await connectClient(grant, { system: { system: "ios" }, changes: [] });
  const current = await connectClient(grant, {
    protocolVersion: PROTOCOL_VERSION,
    changes: ["offer-answers"],
  });
  const oldCard = (await old.invoke("inf:cards:list", []))[0] as {
    actions: { id: string; declines?: boolean; effect?: unknown }[];
  };
  expect(oldCard.actions.map((action) => action.id)).toEqual([
    "keep-going-on-credits",
    "keep-waiting",
  ]);
  expect(oldCard.actions[1]?.declines).toBe(true);
  expect(oldCard.actions[1]?.effect).toBeUndefined();
  expect((await oldPhone.invoke("inf:cards:list", []))[0]).toEqual(card);
  expect((await current.invoke("inf:cards:list", []))[0]).toEqual(card);
  at.events.emit("inf:cards", [card]);
  const oldPush = await old.push((push) => push.channel === "inf:cards");
  expect(
    ((oldPush.payload as { actions: { id: string; effect?: unknown }[] }[])[0]?.actions ?? [])[1]
      ?.effect,
  ).toBeUndefined();
  for (const view of [old, oldPhone, current]) await view.close();
});

// Intent: review R1 of the connector change (`connector-services.md`) - an older
// desktop view decodes a host operation, a record's `through` and the
// integrations view strictly, so the home leaves a connected service's shapes
// off what it sends a view that does not list `connector-services`.
it("leaves the connect card's buttons, a service's mark and the connectors list off a view that cannot read them", async () => {
  const card = cardSchema.parse({
    id: "card-connector-chatbot",
    author: "host",
    priority: 30,
    title: "Allow chatbot to use Infinitary?",
    meta: "firstmate",
    body: "<p>Allow it?</p>",
    actions: [
      {
        id: "allow",
        label: "Allow",
        effect: { kind: "host", op: "connector-allow", arg: "chatbot" },
      },
      {
        id: "not-now",
        label: "Not now",
        effect: { kind: "host", op: "connector-decline", arg: "chatbot" },
      },
      { id: "later", label: "Later" },
    ],
    status: "ready",
    createdAt: 1000,
  });
  const ids = (value: unknown) =>
    (value as { actions: { id: string }[] }).actions.map((action) => action.id);
  const turn = { you: "hello", reply: null, through: "connector:chatbot" };
  const view = {
    integrations: [],
    addable: [],
    connectors: [
      {
        name: "chatbot",
        state: "connected",
        paused: false,
        abilities: ["read"],
        grants: [],
        picks: [],
      },
    ],
  };
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:cards:list") return [card];
      if (channel === "inf:conversation:last-turn") return turn;
      if (channel === "inf:integrations:list") return view;
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const old = await connectClient(grant, { protocolVersion: PROTOCOL_VERSION, changes: [] });
  const current = await connectClient(grant, {
    protocolVersion: PROTOCOL_VERSION,
    changes: ["connector-services"],
  });
  const phone = await connectClient(grant, { system: { system: "ios" }, changes: [] });
  expect(ids((await old.invoke("inf:cards:list", []))[0])).toEqual(["later"]);
  expect(ids((await current.invoke("inf:cards:list", []))[0])).toEqual([
    "allow",
    "not-now",
    "later",
  ]);
  // FORK-667 part 1: a phone of any build presses the connect and press cards' buttons,
  // yet reads neither a service's mark nor the list of services.
  expect(ids((await phone.invoke("inf:cards:list", []))[0])).toEqual(["allow", "not-now", "later"]);
  expect(await phone.invoke("inf:conversation:last-turn", [])).toEqual({
    you: "hello",
    reply: null,
  });
  expect(await phone.invoke("inf:integrations:list", [])).toEqual({
    integrations: [],
    addable: [],
  });
  expect(await old.invoke("inf:conversation:last-turn", [])).toEqual({ you: "hello", reply: null });
  expect(await current.invoke("inf:conversation:last-turn", [])).toEqual(turn);
  expect(await old.invoke("inf:integrations:list", [])).toEqual({ integrations: [], addable: [] });
  expect(await current.invoke("inf:integrations:list", [])).toEqual(view);
  at.events.emit("inf:cards", [card]);
  expect(
    ids(((await old.push((push) => push.channel === "inf:cards")).payload as unknown[])[0]),
  ).toEqual(["later"]);
  for (const one of [old, phone, current]) await one.close();
});

// Intent: INA-437's Use a setup token button (`setup-token-choice.md`) - an
// older desktop view decodes a host operation strictly, so the home leaves the
// button off what it sends a view that does not list the change.
it("leaves Use a setup token off a view that cannot read it", async () => {
  const card = cardSchema.parse({
    id: "card-claude-own-folder-acct_max",
    author: "host",
    priority: 30,
    title: "Sign in to alex@example.com once more",
    meta: "firstmate",
    body: "<p>Sign in.</p>",
    actions: [
      {
        id: "sign-in",
        label: "Sign in",
        effect: { kind: "host", op: "restore-account", arg: "acct_max" },
      },
      {
        id: "use-setup-token",
        label: "Use a setup token",
        effect: { kind: "host", op: "use-setup-token", arg: "acct_max" },
      },
    ],
    status: "ready",
    createdAt: 1000,
  });
  const ids = (value: unknown) =>
    (value as { actions: { id: string }[] }).actions.map((action) => action.id);
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:cards:list") return [card];
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const old = await connectClient(grant, { protocolVersion: PROTOCOL_VERSION, changes: [] });
  const current = await connectClient(grant, {
    protocolVersion: PROTOCOL_VERSION,
    changes: ["setup-token-choice"],
  });
  expect(ids((await old.invoke("inf:cards:list", []))[0])).toEqual(["sign-in"]);
  expect(ids((await current.invoke("inf:cards:list", []))[0])).toEqual([
    "sign-in",
    "use-setup-token",
  ]);
  for (const one of [old, current]) await one.close();
});

// Intent: INA-445's card button (`setup-token-mint-on-work.md`) - an older view decodes the
// `mint-setup-token` host operation strictly, so it never gets a card carrying it.
it("leaves a card whose button makes a setup token off a view that cannot read it", async () => {
  const card = cardSchema.parse({
    id: "card-claude-own-folder-acct_max",
    author: "host",
    priority: 30,
    title: "Sign in to alex@example.com once more",
    meta: "firstmate",
    body: "<p>Sign in.</p>",
    actions: [
      {
        id: "sign-in",
        label: "Sign in",
        effect: { kind: "host", op: "restore-account", arg: "acct_max" },
      },
      {
        id: "use-setup-token",
        label: "Use a setup token",
        effect: { kind: "host", op: "mint-setup-token", arg: "acct_max" },
      },
    ],
    status: "ready",
    createdAt: 1000,
  });
  const ids = (value: unknown) =>
    (value as { actions: { id: string }[] }).actions.map((action) => action.id);
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:cards:list") return [card];
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const old = await connectClient(grant, {
    protocolVersion: PROTOCOL_VERSION,
    changes: ["setup-token-choice"],
  });
  const current = await connectClient(grant, {
    protocolVersion: PROTOCOL_VERSION,
    changes: ["setup-token-choice", "setup-token-mint-on-work"],
  });
  expect(ids((await old.invoke("inf:cards:list", []))[0])).toEqual(["sign-in"]);
  expect(ids((await current.invoke("inf:cards:list", []))[0])).toEqual([
    "sign-in",
    "use-setup-token",
  ]);
  for (const one of [old, current]) await one.close();
});

it("drops a service's mark from a thread push and a captain-turn push for a view that cannot read it", async () => {
  const thread = cardThreadSchema.parse({
    cardId: "card-ask",
    messages: [
      {
        id: 1,
        cardId: "card-ask",
        who: "captain",
        text: "Ship it.",
        at: 1,
        through: "connector:chatbot",
      },
    ],
  });
  const turn = {
    type: "user_turn",
    text: "Status?",
    through: "connector:chatbot",
    askId: "ask-1",
  } as const;
  const at = await home({ dispatch: (async () => thread) as CoreDispatch });
  const grant = await at.join();
  const old = await connectClient(grant, { protocolVersion: PROTOCOL_VERSION, changes: [] });
  const current = await connectClient(grant, {
    protocolVersion: PROTOCOL_VERSION,
    changes: ["connector-services"],
  });
  at.events.emit("inf:cards:thread", thread);
  at.events.emit("inf:event", turn);
  const threadOf = async (view: typeof old) =>
    (await view.push((push) => push.channel === "inf:cards:thread")).payload as {
      messages: { text: string; through?: string }[];
    };
  const turnOf = async (view: typeof old) =>
    (await view.push((push) => push.channel === "inf:event")).payload as {
      text: string;
      through?: string;
    };
  expect((await threadOf(old)).messages[0]).toEqual(expect.objectContaining({ text: "Ship it." }));
  expect((await threadOf(old)).messages[0]?.through).toBeUndefined();
  expect((await threadOf(current)).messages[0]?.through).toBe("connector:chatbot");
  expect((await turnOf(old)).through).toBeUndefined();
  expect((await turnOf(old)).text).toBe("Status?");
  expect((await turnOf(current)).through).toBe("connector:chatbot");
  for (const one of [old, current]) await one.close();
});

// FORK-182: a Mac view whose hello lacks `update-computer` reads a card's host op as a closed set,
// so it gets the buttons as the open effect its own window runs; a phone keeps the host op.
describe("an update card for a view without update-computer", () => {
  const card = {
    id: "card-device-update-m1studio1",
    actions: [
      {
        id: "update@0.8.17>0.8.16",
        label: "Update it",
        effect: { kind: "host", op: "update-computer", arg: "m1studio1" },
      },
      {
        id: "update@source:c",
        label: "Match",
        effect: { kind: "host", op: "update-computer", arg: "mac-mini" },
      },
      { id: "not-now@0.8.17>0.8.16", label: "Not now" },
    ],
  };
  const frame = JSON.stringify({ payload: [card] });
  const effects = (text: string) =>
    JSON.parse(text).payload[0].actions.map((action: { effect?: unknown }) => action.effect);

  it("reads Update it and Match as the open effects that update on arrival", () => {
    const reads = actionReadsFor({
      protocolVersion: PROTOCOL_VERSION,
      changes: [],
      system: "macos",
    });
    expect(reads.updateComputer).toBe(false);
    expect(effects(frameWithoutUnreadActions(frame, reads))).toEqual([
      { kind: "open", target: "devices", update: "m1studio1" },
      { kind: "open", target: "devices", update: "mac-mini" },
      undefined,
    ]);
  });

  it("keeps the host op for a desktop view that lists the change and for a phone", () => {
    for (const hello of [
      { changes: ["update-computer"], system: "macos" },
      { changes: [], system: "ios" },
      { changes: [], system: "android" },
    ]) {
      const reads = actionReadsFor({ protocolVersion: PROTOCOL_VERSION, ...hello });
      expect(frameWithoutUnreadActions(frame, reads)).toBe(frame);
    }
  });
});

// FORK-495: a view that does not list `card-pages` reads a host operation as a
// closed set, so it gets a card page's note with no buttons.
describe("a card page's note for a view without the card-pages change", () => {
  const note = JSON.stringify({
    id: "card-page-pg-0123456789ab",
    actions: [
      {
        id: "open-card-page",
        effect: { kind: "host", op: "open-card-page", arg: "pg-0123456789ab" },
      },
      {
        id: "end-card-page",
        effect: { kind: "host", op: "end-card-page", arg: "pg-0123456789ab" },
      },
    ],
  });

  it("drops both buttons for an older view and keeps them for one that lists the change", () => {
    expect(readsCardPages([])).toBe(false);
    expect(readsCardPages(["card-pages"])).toBe(true);
    expect(
      JSON.parse(
        frameWithoutUnreadActions(note, { taskAllow: true, keepGoing: true, cardPages: false }),
      ).actions,
    ).toEqual([]);
    expect(
      frameWithoutUnreadActions(note, { taskAllow: true, keepGoing: true, cardPages: true }),
    ).toBe(note);
  });
});

// FORK-441 piece 2: an ask's Keep offer carries a drop strip, scopes and file
// marks. A view that lists `secrets-ask` but not `secrets-ask-file` reads the
// offer strictly, so it gets the offer without them and still draws Keep.
it("leaves the drop strip, scope and file marks off the Keep offer of a view that does not list them", () => {
  const offer = {
    drop: true,
    template: true,
    fields: [
      { id: "s1", name: "Stripe key", scope: "Read charges", filled: "creds.env" },
      { id: "s2", name: "Signing key", file: "AuthKey_*.p8" },
    ],
  };
  const frame = JSON.stringify({
    actions: [
      { id: "pass", effect: { kind: "host", op: "secrets-keep", arg: JSON.stringify(offer) } },
    ],
  });
  const read = (changes: string[]) => {
    const out = JSON.parse(
      frameWithoutUnreadActions(
        frame,
        actionReadsFor({ protocolVersion: PROTOCOL_VERSION, changes }),
      ),
    ) as { actions: { effect: { arg: string } }[] };
    return JSON.parse(out.actions[0]?.effect.arg ?? "{}");
  };
  expect(read(["secrets-ask"])).toEqual({
    fields: [
      { id: "s1", name: "Stripe key" },
      { id: "s2", name: "Signing key" },
    ],
  });
  expect(read(["secrets-ask", "secrets-ask-file"])).toEqual(offer);
});

// Intent: the approved plan's "It works from every window and phone that can answer cards, or the
// card says which cannot and why" (`setting-press.md`): an older desktop view cannot read the
// press's operation, so it is sent the card with Not now and a line saying where to answer it.
it("sends a setting's card to an older desktop view without its press, saying where to answer it", async () => {
  let card = {} as Card;
  const press = new SettingPressCards({
    facts: {
      devices: () => [],
      homeName: () => "Mac mini",
      abilitiesUnreadable: () => false,
      keepsCopy: () => false,
      scheduler: { isOn: () => false, canTurn: () => true, waiting: () => 0 },
      keptJobs: () => [],
    },
    raise: (raised) => {
      card = cardSchema.parse({ ...hostCard(raised), createdAt: 1000 });
    },
  });
  press.propose("device-scheduler", { deviceId: null, on: true });
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:cards:list") return [card];
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const grant = await at.join();
  const old = await connectClient(grant, { protocolVersion: PROTOCOL_VERSION, changes: [] });
  const phone = await connectClient(grant, { system: { system: "ios" }, changes: [] });
  const current = await connectClient(grant, {
    protocolVersion: PROTOCOL_VERSION,
    changes: ["setting-press"],
  });
  at.events.emit("inf:cards", [card]);
  const pushed = await old.push((push) => push.channel === "inf:cards");
  for (const shown of [
    (await old.invoke("inf:cards:list", []))[0],
    (pushed.payload as Card[])[0],
  ] as Card[]) {
    expect(shown.actions.map((action) => action.id)).toEqual(["not-now"]);
    expect(shown.body.startsWith(card.body)).toBe(true);
    expect(shown.body.slice(card.body.length)).toContain("devicesPressElsewhere");
  }
  expect((await phone.invoke("inf:cards:list", []))[0]).toEqual(card);
  expect((await current.invoke("inf:cards:list", []))[0]).toEqual(card);
  for (const view of [old, phone, current]) await view.close();
});
