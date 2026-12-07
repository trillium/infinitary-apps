import type { ConnectorServiceView } from "@shared/connector";
import { ABILITY_WORDS, KIND_WORDS } from "@shared/connectorWords";
import { formatDateTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { Button } from "../design";

/**
 * The services connected through `infinitary-axi mcp` (docs/connector.md):
 * what each may press, when it last asked, Pause and Remove.
 */
export function ConnectorsSection({
  services,
  onPause,
  onRemove,
}: {
  services: readonly ConnectorServiceView[];
  onPause: (name: string, paused: boolean) => void;
  onRemove: (name: string) => void;
}) {
  return (
    <div className="fm-forges-box fm-integrations-inbox" data-connectors-section="">
      <div className="fm-integrations-inbox-title">{m.settingsConnectorTitle()}</div>
      <p className="fm-integrations-door-lead">{m.settingsConnectorIntro()}</p>
      {services.map((service) => (
        <div key={service.name} className="fm-integrations-door" data-connector={service.name}>
          <div className="fm-integrations-door-line">
            <code>{service.name}</code>
            <span className="fm-integrations-door-buttons">
              {service.state === "connected" && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onPause(service.name, !service.paused)}
                >
                  {service.paused ? m.settingsConnectorResume() : m.settingsConnectorPause()}
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={() => onRemove(service.name)}>
                {m.settingsConnectorRemove()}
              </Button>
            </span>
          </div>
          <p className="fm-integrations-door-note" data-connector-state={service.state}>
            {service.state === "pending"
              ? m.settingsConnectorWaiting()
              : service.state === "refused"
                ? m.settingsConnectorRefused()
                : service.paused
                  ? m.settingsConnectorPaused()
                  : service.abilities.map((one) => ABILITY_WORDS[one]()).join(" · ")}
          </p>
          {service.state === "connected" && (
            <p className="fm-integrations-door-note" data-connector-grants="">
              {service.grants.length > 0
                ? m.settingsConnectorGrants({
                    kinds: service.grants.map((one) => KIND_WORDS[one]()).join(" · "),
                  })
                : m.settingsConnectorNoGrants()}
              {" · "}
              {service.lastUsedAt === undefined
                ? m.settingsConnectorNeverUsed()
                : m.settingsConnectorLastUsed({
                    when: formatDateTime(service.lastUsedAt, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }),
                  })}
            </p>
          )}
          {service.picks.slice(-3).map((pick) => (
            <p
              key={`${pick.card}-${pick.action}`}
              className="fm-integrations-door-note"
              data-connector-pick=""
            >
              {m.settingsConnectorPick({ label: pick.label, kind: KIND_WORDS[pick.kind]() })}
            </p>
          ))}
        </div>
      ))}
    </div>
  );
}
