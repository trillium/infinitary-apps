/**
 * A connected service cannot answer the connect card (docs/connector.md,
 * "Consents"): the review of INA-118 found a service holding no grants could
 * press Allow on another service's connect card and give it every kind,
 * merge included. The card stays up for the captain's own click.
 */
import { describe, expect, it } from "vitest";
import { fakeCrewmate, fakeCrewTimersEachTest, setup } from "../../../tests/helpers/crewHarness";
import { asTheConnector } from "../askedFromTheCommand";
import { ConnectorWindowOnly } from "../connector/grants";

fakeCrewTimersEachTest();

const CONNECT_CARD = "card-connector-other-service";

function raiseConnectCard(h: ReturnType<typeof setup>) {
  h.supervisor.cards.put({
    id: CONNECT_CARD,
    author: "host",
    priority: 40,
    title: "Allow other-service to use Infinitary?",
    meta: "",
    body: "<p>Allow it?</p>",
    actions: [
      {
        id: "allow",
        label: "Allow",
        variant: "primary",
        default: true,
        effect: { kind: "host", op: "connector-allow", arg: "other-service" },
      },
      {
        id: "not-now",
        label: "Not now",
        variant: "secondary",
        declines: true,
        effect: { kind: "host", op: "connector-decline", arg: "other-service" },
      },
    ],
    status: "ready",
    createdAt: 1,
    width: "regular",
  });
}

describe("a connected service pressing a connect card", () => {
  it.each(["allow", "not-now"])(
    "is refused on %s even with every grant held, and leaves the card up",
    (action) => {
      const h = setup(fakeCrewmate());
      raiseConnectCard(h);

      expect(() =>
        asTheConnector(
          "granting-service",
          () => true,
          () => h.supervisor.cardActions.act(CONNECT_CARD, action, "chrome"),
        ),
      ).toThrow(ConnectorWindowOnly);

      expect(h.supervisor.cards.get(CONNECT_CARD)).toBeDefined();
    },
  );
});
