import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConnectorSwitchRowView } from "./ConnectorSwitchRow";

/**
 * The batch switch's row (docs/connector.md, "Many cards in one call"): the
 * captain asked for a setting that is on by default, so a row drawn from
 * `{ on: true }` shows its switch on, and one drawn from `{ on: false }` shows it off.
 */

const row = (on: boolean) =>
  renderToStaticMarkup(
    <ConnectorSwitchRowView
      name="batch"
      on={on}
      title="Let programs read and finish many cards at once"
      note="A note"
      onChange={() => {}}
    />,
  );

describe("a connector switch row", () => {
  it("shows the batch switch on, named by its attribute and its title", () => {
    const html = row(true);
    expect(html).toContain('data-connector-batch="on"');
    expect(html).toContain("Let programs read and finish many cards at once");
    expect(html).toMatch(
      /role="switch"[^>]*aria-checked="true"|aria-checked="true"[^>]*role="switch"/,
    );
  });

  it("shows it off once turned off", () => {
    const html = row(false);
    expect(html).toContain('data-connector-batch="off"');
    expect(html).toMatch(/aria-checked="false"/);
  });
});
