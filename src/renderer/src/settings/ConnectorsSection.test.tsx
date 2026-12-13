import type { ConnectorServiceView } from "@shared/connector";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConnectorsSection } from "./ConnectorsSection";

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

const render = (service: ConnectorServiceView) =>
  renderToStaticMarkup(<ConnectorsSection services={[service]} onView={() => {}} />);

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
});
