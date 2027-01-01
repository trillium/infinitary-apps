import {
  CONNECTOR_ADMIN,
  CONNECTOR_EVERY_BUTTON,
  CONSENT_KINDS,
  type ConnectorServiceView,
} from "@shared/connector";
import { ABILITY_WORDS, KIND_WORDS } from "@shared/connectorWords";
import { FACT_GAP } from "@shared/factGap";
import * as m from "@shared/i18n/messages.generated";
import { WINDOW_RUN_SCREENS_CHANGE } from "@shared/windowRun";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { abilitiesToTick, ConnectorsSectionView, kindsToTick } from "./ConnectorsSection";

/**
 * docs/connector.md, "What is kept": Settings lists a connected service with
 * a tick for each ability and consent, so the captain changes what it may do
 * without removing and reconnecting it.
 */

const SERVICE: ConnectorServiceView = {
  name: "duet",
  state: "connected",
  paused: false,
  abilities: ["read", "talk"],
  grants: ["merge"],
  picks: [],
};

const HOME = [
  "connector-allowed",
  "screens",
  WINDOW_RUN_SCREENS_CHANGE,
  CONNECTOR_EVERY_BUTTON,
  CONNECTOR_ADMIN,
];

const render = (service: ConnectorServiceView, homeTakesTicks = true, homeChanges = HOME) =>
  renderToStaticMarkup(
    <ConnectorsSectionView
      services={[service]}
      onView={() => {}}
      homeTakesTicks={homeTakesTicks}
      abilities={abilitiesToTick(homeChanges)}
      kinds={kindsToTick(homeChanges)}
    />,
  );

const tickOf = (html: string, attribute: string, value: string) =>
  new RegExp(`<input[^>]*${attribute}="${value}"[^>]*>`).exec(html)?.[0];

describe("a connected service's ticks", () => {
  it("shows answer unticked when the captain left it off, and the others as ticked", () => {
    const html = render(SERVICE);
    expect(tickOf(html, "data-connector-ability", "answer")).not.toContain('checked=""');
    expect(tickOf(html, "data-connector-ability", "read")).toContain('checked=""');
    expect(tickOf(html, "data-connector-grant", "merge")).toContain('checked=""');
    expect(tickOf(html, "data-connector-grant", "discard")).not.toContain('checked=""');
  });

  it("shows answer ticked once it is allowed", () => {
    const html = render({ ...SERVICE, abilities: ["read", "answer"] });
    expect(tickOf(html, "data-connector-ability", "answer")).toContain('checked=""');
  });

  it("offers no ticks for a service still waiting on its card", () => {
    const html = render({ ...SERVICE, state: "pending", abilities: [], grants: [] });
    expect(html).not.toContain("data-connector-ability");
  });

  it("keeps the read-only words, with no ticks, on a home that lacks connector-allowed", () => {
    const html = render(SERVICE, false);
    expect(html).not.toContain("data-connector-ability");
    expect(html).toContain("data-connector-use");
    expect(html).toContain(
      `${m.settingsConnectorGrants({ kinds: KIND_WORDS.merge() })}${FACT_GAP}`,
    );
  });

  it("sets what a service may do there, and the consents it may press, apart by the wide gap", () => {
    const html = render(
      { ...SERVICE, abilities: ["read", "answer"], grants: ["merge", "discard"] },
      false,
    );
    expect(html).toContain([ABILITY_WORDS.read(), ABILITY_WORDS.answer()].join(FACT_GAP));
    expect(html).toContain([KIND_WORDS.merge(), KIND_WORDS.discard()].join(FACT_GAP));
  });

  it("draws no empty state line for a connected, unpaused service", () => {
    expect(render(SERVICE)).not.toContain("data-connector-state");
  });

  // docs/screens.md: a home built before screens refuses a screens tick, so the window offers none there.
  it("offers the screens tick only on a home that keeps screens", () => {
    expect(tickOf(render(SERVICE), "data-connector-ability", "screens")).toBeDefined();
    const older = render(SERVICE, true, ["connector-allowed"]);
    expect(tickOf(older, "data-connector-ability", "screens")).toBeUndefined();
    expect(tickOf(older, "data-connector-ability", "read")).toContain('checked=""');
  });

  // window-run-screens.md: a home built before the commands ability refuses its tick, so the window offers none there.
  it("offers the commands tick only on a home that runs window commands on screens", () => {
    expect(tickOf(render(SERVICE), "data-connector-ability", "commands")).toBeDefined();
    const older = render(SERVICE, true, ["connector-allowed", "screens"]);
    expect(tickOf(older, "data-connector-ability", "commands")).toBeUndefined();
    expect(tickOf(older, "data-connector-ability", "screens")).toBeDefined();
  });

  // The captain's ask that a program press every button on the grants they choose (FORK-663):
  // each consent has its tick, and none of the newer ones is ticked on a service connected before them.
  it("offers a tick for every consent, the newer ones unticked on a service that holds none", () => {
    const html = render(SERVICE);
    const ticked = CONSENT_KINDS.filter((kind) =>
      tickOf(html, "data-connector-grant", kind)?.includes('checked=""'),
    );
    expect(CONSENT_KINDS.filter((kind) => !tickOf(html, "data-connector-grant", kind))).toEqual([]);
    expect(ticked).toEqual(["merge"]);
  });

  // connector-every-button.md and connector-admin.md: a home built before either refuses the ticks
  // that came with it, so the window offers none there.
  it("offers the newer consents only on a home that knows them", () => {
    const offered = (homeChanges: string[]) => {
      const html = render(SERVICE, true, homeChanges);
      return CONSENT_KINDS.filter((kind) => tickOf(html, "data-connector-grant", kind));
    };
    const first = [
      "merge",
      "discard",
      "request_write",
      "allows",
      "validation",
      "required_action",
      "browser",
      "integration",
      "danger",
    ];
    const beforeAdmins = HOME.filter((one) => one !== CONNECTOR_ADMIN);
    expect(offered(beforeAdmins)).toEqual([...first, "standing", "app", "secrets", "connector"]);
    expect(offered(beforeAdmins.filter((one) => one !== CONNECTOR_EVERY_BUTTON))).toEqual(first);
  });
});

/** docs/connector.md, "A client of one project": Settings shows each client's project and no consent ticks. */
describe("a client of one project", () => {
  const PROJECTS = [
    { id: "p-acme", name: "Acme site" },
    { id: "p-other", name: "Other" },
  ];
  const html = (service: ConnectorServiceView, projects: typeof PROJECTS | null = PROJECTS) =>
    renderToStaticMarkup(
      <ConnectorsSectionView
        services={[service]}
        onView={() => {}}
        homeTakesTicks
        abilities={abilitiesToTick(HOME)}
        kinds={kindsToTick(HOME)}
        projects={projects ?? undefined}
      />,
    );

  it("names the project and draws no ability or consent tick", () => {
    const out = html({ ...SERVICE, abilities: ["read", "answer"], grants: [], project: "p-acme" });
    expect(out.replaceAll("&#x27;", "'")).toContain(
      m.settingsConnectorClientOf({ project: "Acme site", service: SERVICE.name }),
    );
    expect(out).toMatch(/<option value="p-acme" selected=""/);
    expect(out).not.toContain("data-connector-ability");
    expect(out).not.toContain("data-connector-grant");
  });

  it("offers the project row to a service with no limit, beside its ticks", () => {
    const out = html(SERVICE);
    expect(out).toContain("data-connector-project");
    expect(out).not.toContain("data-connector-client");
    expect(out).toContain("data-connector-ability");
  });

  it("offers no project row on a home that lacks the change", () => {
    expect(html(SERVICE, null)).not.toContain("data-connector-project");
  });
});

/** FORK-425, piece 2: a client's answer page row, on a home that keeps one. */
describe("a client's answer page", () => {
  const CLIENT: ConnectorServiceView = {
    ...SERVICE,
    abilities: ["read", "answer"],
    grants: [],
    project: "p-acme",
  };
  const html = (service: ConnectorServiceView, answerPage: boolean) =>
    renderToStaticMarkup(
      <ConnectorsSectionView
        services={[service]}
        onView={() => {}}
        homeTakesTicks
        abilities={abilitiesToTick(HOME)}
        kinds={kindsToTick(HOME)}
        projects={[{ id: "p-acme", name: "Acme site" }]}
        answerPage={answerPage}
      />,
    );

  it("offers Make link alone until the client has a link, then Copy link, New link and End link", () => {
    const none = html(CLIENT, true);
    expect(none).toContain("data-connector-answer");
    expect(none).toContain(m.settingsConnectorAnswerMake());
    expect(none).not.toContain(m.settingsConnectorAnswerCopy());
    const made = html({ ...CLIENT, answerLink: true }, true);
    for (const words of [
      m.settingsConnectorAnswerCopy(),
      m.settingsConnectorAnswerNew(),
      m.settingsConnectorAnswerEnd(),
    ])
      expect(made).toContain(words);
  });

  it("draws no row for a service with no limit or on a home that lacks the change", () => {
    expect(html(SERVICE, true)).not.toContain("data-connector-answer");
    expect(html(CLIENT, false)).not.toContain("data-connector-answer");
  });
});

/** The switch for the card a refused press raises (`connector-ask-on-refusal.md`), on by default. */
describe("a connected service's press-card switch", () => {
  const html = (service: ConnectorServiceView, askSwitch: boolean) =>
    renderToStaticMarkup(
      <ConnectorsSectionView
        services={[service]}
        onView={() => {}}
        homeTakesTicks
        abilities={abilitiesToTick(HOME)}
        kinds={kindsToTick(HOME)}
        askSwitch={askSwitch}
      />,
    );
  const switchOf = (page: string) => /<input[^>]*>(?=<span>Ask me on a card)/.exec(page)?.[0];

  it("is ticked while the service says nothing, and unticked once it says asks is false", () => {
    expect(switchOf(html(SERVICE, true))).toContain('checked=""');
    expect(switchOf(html({ ...SERVICE, asks: false }, true))).not.toContain('checked=""');
    expect(html(SERVICE, true)).toContain(m.settingsConnectorAsks());
  });

  it("is not drawn on a home that lacks the change", () => {
    expect(html(SERVICE, false)).not.toContain(m.settingsConnectorAsks());
  });
});

/** The Allow everything switch (`connector-allow-everything.md`), above the ticks it covers. */
describe("a connected service's Allow everything switch", () => {
  const html = (service: ConnectorServiceView, everythingSwitch: boolean) =>
    renderToStaticMarkup(
      <ConnectorsSectionView
        services={[service]}
        onView={() => {}}
        homeTakesTicks
        abilities={abilitiesToTick(HOME)}
        kinds={kindsToTick(HOME)}
        everythingSwitch={everythingSwitch}
      />,
    );
  const switchOf = (page: string) =>
    /<label[^>]*data-connector-everything[^>]*><input[^>]*>/.exec(page)?.[0];

  it("is unticked while the service says nothing, ticked with the covered note once everything is true", () => {
    expect(switchOf(html(SERVICE, true))).not.toContain('checked=""');
    expect(html(SERVICE, true)).not.toContain("data-connector-covered");
    const on = html({ ...SERVICE, everything: true }, true);
    expect(switchOf(on)).toContain('checked=""');
    expect(on).toContain(m.settingsConnectorEverythingCovered());
  });

  it("is not drawn on a home that lacks the change", () => {
    expect(html(SERVICE, false)).not.toContain("data-connector-everything");
  });
});
