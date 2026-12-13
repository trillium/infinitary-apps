import type { ConnectorServiceView } from "@shared/connector";
import { KIND_WORDS } from "@shared/connectorWords";
import * as m from "@shared/i18n/messages.generated";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { abilitiesToTick, ConnectorsSectionView } from "./ConnectorsSection";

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

const HOME = ["connector-allowed", "screens"];

const render = (service: ConnectorServiceView, homeTakesTicks = true, homeChanges = HOME) =>
  renderToStaticMarkup(
    <ConnectorsSectionView
      services={[service]}
      onView={() => {}}
      homeTakesTicks={homeTakesTicks}
      abilities={abilitiesToTick(homeChanges)}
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
    expect(html).toContain(m.settingsConnectorGrants({ kinds: KIND_WORDS.merge() }));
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
});
