import { CONNECTOR_ABILITIES, CONNECTOR_ADMIN, CONNECTOR_EVERY_BUTTON } from "@shared/connector";
import { SCREEN_VIEW, SCREENS, type ScreenShow } from "@shared/screens";
import { WINDOW_RUN_SCREENS_CHANGE } from "@shared/windowRun";
import { expect, it } from "vitest";
import { connectClient } from "../../../tests/helpers/connectionClient";
import { changed, home } from "../../../tests/helpers/connectionHome";
import type { CoreDispatch } from "../dispatcher";

// The screens on the connection (docs/screens.md, `screens.md`), with a stand-in core as
// src/core/connection/connection.test.ts drives it.

// FORK-403: a program's show and press go only to the screens that read them, outside the
// numbering, so a stream of them never moves a dropped window's place in the journal.
it("sends what a program asks of the screens live to a view whose hello lists the change, and none to one that does not", async () => {
  const at = await home();
  const listing = await connectClient(await at.join(), { changes: [SCREENS] });
  const other = await connectClient(await at.join(), { changes: [] });
  const first = await connectClient(await at.join());
  changed(at.events);
  await first.push(() => true);
  const cursor = first.cursor();

  const show: ScreenShow = { card: "card-release-window", press: "morning" };
  at.events.emit("inf:screens:show", show);
  changed(at.events);

  for (const view of [listing, other]) await view.push((push) => push.seq === cursor.seq + 1);
  expect(listing.lives).toEqual([{ channel: "inf:screens:show", payload: show }]);
  expect(listing.pushes.map((push) => push.channel)).not.toContain("inf:screens:show");
  expect(other.lives).toEqual([]);
  expect(other.pushes.map((push) => push.channel)).not.toContain("inf:screens:show");
  await first.close();
});

// FORK-844: an older window or phone reads a show as a closed shape, so an ask of how a card is viewed goes only to a
// view that lists the change, while a plain show still reaches both.
it("sends an ask of how a card is viewed only to a view whose hello lists screen-view", async () => {
  const at = await home();
  const older = await connectClient(await at.join(), { changes: [SCREENS] });
  const current = await connectClient(await at.join(), { changes: [SCREENS, SCREEN_VIEW] });
  const plain: ScreenShow = { card: "card-release-window", screen: "phone-a" };
  const viewed: ScreenShow = { ...plain, view: { maximized: true, scroll: 0.5 } };
  at.events.emit("inf:screens:show", viewed);
  at.events.emit("inf:screens:show", plain);
  changed(at.events);
  for (const view of [older, current]) await view.push(() => true);
  expect(current.lives.map((live) => live.payload)).toEqual([viewed, plain]);
  expect(older.lives.map((live) => live.payload)).toEqual([plain]);
  for (const view of [older, current]) await view.close();
});

// FORK-403: the captain ticks a program's screens ability on its connect card, and an older
// desktop view decodes a service's abilities as a closed list, so the home leaves `screens`
// off what it sends a view that does not list the change - the list, and (its review) the
// answer to pausing or removing a service, which carries the same list.
it("leaves a service's screens ability off a view that cannot read it", async () => {
  const view = {
    integrations: [],
    addable: [],
    connectors: [
      {
        name: "kiosk",
        state: "connected",
        paused: false,
        abilities: [...CONNECTOR_ABILITIES],
        grants: [],
        picks: [],
      },
    ],
  };
  const at = await home({
    dispatch: (async (channel) => {
      if (
        channel === "inf:integrations:list" ||
        channel === "inf:connector:pause" ||
        channel === "inf:connector:remove"
      )
        return view;
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const older = await connectClient(await at.join(), { changes: ["connector-services"] });
  const current = await connectClient(await at.join(), {
    changes: ["connector-services", SCREENS, WINDOW_RUN_SCREENS_CHANGE],
  });
  const olderReads = {
    ...view,
    connectors: [{ ...view.connectors[0], abilities: ["read", "notes", "talk", "answer", "run"] }],
  };
  expect(await older.invoke("inf:integrations:list", [])).toEqual(olderReads);
  expect(await older.invoke("inf:connector:pause", ["kiosk", true])).toEqual(olderReads);
  expect(await older.invoke("inf:connector:remove", ["kiosk"])).toEqual(olderReads);
  expect(await current.invoke("inf:integrations:list", [])).toEqual(view);
  expect(await current.invoke("inf:connector:pause", ["kiosk", true])).toEqual(view);
  for (const one of [older, current]) await one.close();
});

// window-run-screens.md: the commands ability came after screens, so a view that reads a
// service's screens ability but lists no window-run-screens still decodes the abilities as a
// closed list without commands, and the home leaves commands off what it sends that view.
it("leaves a service's commands ability off a view that cannot read it", async () => {
  const view = {
    integrations: [],
    addable: [],
    connectors: [
      {
        name: "kiosk",
        state: "connected",
        paused: false,
        abilities: ["read", "screens", "commands"],
        grants: [],
        picks: [],
      },
    ],
  };
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:integrations:list" || channel === "inf:connector:allowed") return view;
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const screensOnly = await connectClient(await at.join(), {
    changes: ["connector-services", SCREENS],
  });
  const current = await connectClient(await at.join(), {
    changes: ["connector-services", SCREENS, WINDOW_RUN_SCREENS_CHANGE],
  });
  const screensOnlyReads = {
    ...view,
    connectors: [{ ...view.connectors[0], abilities: ["read", "screens"] }],
  };
  expect(await screensOnly.invoke("inf:integrations:list", [])).toEqual(screensOnlyReads);
  expect(
    await screensOnly.invoke("inf:connector:allowed", ["kiosk", { ability: "read", on: true }]),
  ).toEqual(screensOnlyReads);
  expect(await current.invoke("inf:integrations:list", [])).toEqual(view);
  for (const one of [screensOnly, current]) await one.close();
});

// connector-client-project.md: a service's `project` is a field an older desktop view's strict
// integrations view cannot read, so the home leaves it off what it sends a view that does not list the change.
it("leaves a service's project off a view that cannot read it", async () => {
  const view = {
    integrations: [],
    addable: [],
    connectors: [
      {
        name: "acme-client",
        state: "connected",
        paused: false,
        abilities: ["read", "answer"],
        grants: [],
        project: "p-acme",
        picks: [],
      },
    ],
  };
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:integrations:list" || channel === "inf:connector:allowed") return view;
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const older = await connectClient(await at.join(), { changes: ["connector-services"] });
  const current = await connectClient(await at.join(), {
    changes: ["connector-services", "connector-client-project"],
  });
  const { project: _project, ...bare } = view.connectors[0] as (typeof view.connectors)[0];
  const olderReads = { ...view, connectors: [bare] };
  expect(await older.invoke("inf:integrations:list", [])).toEqual(olderReads);
  expect(
    await older.invoke("inf:connector:allowed", ["acme-client", { ability: "read", on: true }]),
  ).toEqual(olderReads);
  expect(await current.invoke("inf:integrations:list", [])).toEqual(view);
  for (const one of [older, current]) await one.close();
});

// connector-answer-page.md: a service's `answerLink` is a field an older desktop view's strict
// integrations view cannot read, so the home leaves it off what it sends a view that does not list the change.
it("leaves a service's answer link off a view that cannot read it", async () => {
  const view = {
    integrations: [],
    addable: [],
    connectors: [
      {
        name: "acme-client",
        state: "connected",
        paused: false,
        abilities: ["read", "answer"],
        grants: [],
        project: "p-acme",
        answerLink: true,
        picks: [],
      },
    ],
  };
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:integrations:list") return view;
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const older = await connectClient(await at.join(), {
    changes: ["connector-services", "connector-client-project"],
  });
  const current = await connectClient(await at.join(), {
    changes: ["connector-services", "connector-client-project", "connector-answer-page"],
  });
  const { answerLink: _answerLink, ...bare } = view.connectors[0] as (typeof view.connectors)[0];
  expect(await older.invoke("inf:integrations:list", [])).toEqual({ ...view, connectors: [bare] });
  expect(await current.invoke("inf:integrations:list", [])).toEqual(view);
  for (const one of [older, current]) await one.close();
});

// connector-ask-on-refusal.md: a service's `asks` is a field an older desktop view's strict
// integrations view cannot read, so the home leaves it off what it sends a view that does not list the change.
it("leaves a service's press-card switch off a view that cannot read it", async () => {
  const view = {
    integrations: [],
    addable: [],
    connectors: [
      {
        name: "duet",
        state: "connected",
        paused: false,
        abilities: ["read"],
        grants: [],
        asks: false,
        picks: [],
      },
    ],
  };
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:integrations:list") return view;
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const older = await connectClient(await at.join(), { changes: ["connector-services"] });
  const current = await connectClient(await at.join(), {
    changes: ["connector-services", "connector-ask-on-refusal"],
  });
  const { asks: _asks, ...bare } = view.connectors[0] as (typeof view.connectors)[0];
  expect(await older.invoke("inf:integrations:list", [])).toEqual({ ...view, connectors: [bare] });
  expect(await current.invoke("inf:integrations:list", [])).toEqual(view);
  for (const one of [older, current]) await one.close();
});

// connector-allow-everything.md: a service's `everything` is a field an older desktop view's strict
// integrations view cannot read, so the home leaves it off what it sends a view that does not list the change.
it("leaves a service's Allow everything off a view that cannot read it", async () => {
  const view = {
    integrations: [],
    addable: [],
    connectors: [
      {
        name: "duet",
        state: "connected",
        paused: false,
        abilities: ["read"],
        grants: [],
        everything: true,
        picks: [],
      },
    ],
  };
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:integrations:list") return view;
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const older = await connectClient(await at.join(), { changes: ["connector-services"] });
  const current = await connectClient(await at.join(), {
    changes: ["connector-services", "connector-allow-everything"],
  });
  const { everything: _everything, ...bare } = view.connectors[0] as (typeof view.connectors)[0];
  expect(await older.invoke("inf:integrations:list", [])).toEqual({ ...view, connectors: [bare] });
  expect(await current.invoke("inf:integrations:list", [])).toEqual(view);
  for (const one of [older, current]) await one.close();
});

// connector-every-button.md, connector-admin.md: the newer consents are values an older desktop view's strict list of
// grants refuses, so the home leaves them, and a pick kept for one, off what it sends such a view.
it("leaves a service's newer consents and their picks off a view that cannot read them", async () => {
  const pick = (card: string, kind: string) => ({
    card,
    action: "go",
    label: "Go",
    kind,
    at: 1_797_000_000_000,
  });
  const view = {
    integrations: [],
    addable: [],
    connectors: [
      {
        name: "kiosk",
        state: "connected",
        paused: false,
        abilities: ["read", "answer"],
        grants: ["merge", "standing", "app", "secrets", "connector", "spend", "stop"],
        picks: [
          pick("card-ship", "discard"),
          pick("card-page", "app"),
          pick("card-account", "account"),
        ],
      },
    ],
  };
  const at = await home({
    dispatch: (async (channel) => {
      if (channel === "inf:integrations:list" || channel === "inf:connector:allowed") return view;
      throw new Error("Unexpected request");
    }) as CoreDispatch,
  });
  const older = await connectClient(await at.join(), { changes: ["connector-services"] });
  const beforeAdmins = await connectClient(await at.join(), {
    changes: ["connector-services", CONNECTOR_EVERY_BUTTON],
  });
  const current = await connectClient(await at.join(), {
    changes: ["connector-services", CONNECTOR_EVERY_BUTTON, CONNECTOR_ADMIN],
  });
  const reads = (grants: string[], picks: object[]) => ({
    ...view,
    connectors: [{ ...view.connectors[0], grants, picks }],
  });
  const olderReads = reads(["merge"], [pick("card-ship", "discard")]);
  expect(await beforeAdmins.invoke("inf:integrations:list", [])).toEqual(
    reads(
      ["merge", "standing", "app", "secrets", "connector"],
      [pick("card-ship", "discard"), pick("card-page", "app")],
    ),
  );
  expect(await older.invoke("inf:integrations:list", [])).toEqual(olderReads);
  expect(
    await older.invoke("inf:connector:allowed", ["kiosk", { grant: "merge", on: true }]),
  ).toEqual(olderReads);
  expect(await current.invoke("inf:integrations:list", [])).toEqual(view);
  for (const one of [older, beforeAdmins, current]) await one.close();
});
