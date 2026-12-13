import {
  CONNECTOR_ABILITIES,
  CONSENT_KINDS,
  type ConnectorAllowed,
  type ConnectorServiceView,
} from "@shared/connector";
import { ABILITY_WORDS, KIND_WORDS } from "@shared/connectorWords";
import { formatDateTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { IntegrationsView } from "@shared/integrations";
import { Button } from "../design";

/**
 * The services connected through `infinitary-axi mcp` (docs/connector.md):
 * what each may press, when it last asked, Pause and Remove. Nothing shows
 * until a service has connected; each press hands back the Integrations
 * tab's new view.
 */
export function ConnectorsSection({
  services,
  onView,
}: {
  services: readonly ConnectorServiceView[] | undefined;
  onView: (view: IntegrationsView) => void;
}) {
  if (!services?.length) return null;
  const onPause = (name: string, paused: boolean) =>
    void window.infinitary.integrations.pauseConnector(name, paused).then(onView);
  const onAllowed = (name: string, allowed: ConnectorAllowed) =>
    void window.infinitary.integrations.setConnectorAllowed(name, allowed).then(onView);
  const onRemove = (name: string) =>
    void window.infinitary.integrations.removeConnector(name).then(onView);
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
                  : null}
          </p>
          {service.state === "connected" && (
            <>
              <fieldset className="fm-integrations-door-note" data-connector-abilities="">
                <legend>{m.settingsConnectorCardMay()}</legend>
                {CONNECTOR_ABILITIES.map((one) => (
                  <label key={one} style={{ display: "flex", gap: "var(--space-2)" }}>
                    <input
                      type="checkbox"
                      data-connector-ability={one}
                      checked={service.abilities.includes(one)}
                      onChange={(event) =>
                        onAllowed(service.name, {
                          abilities: CONNECTOR_ABILITIES.filter((kept) =>
                            kept === one ? event.target.checked : service.abilities.includes(kept),
                          ),
                          grants: service.grants,
                        })
                      }
                    />
                    <span>{ABILITY_WORDS[one]()}</span>
                  </label>
                ))}
              </fieldset>
              <fieldset className="fm-integrations-door-note" data-connector-grants="">
                <legend>{m.settingsConnectorCardPress()}</legend>
                {CONSENT_KINDS.map((one) => (
                  <label key={one} style={{ display: "flex", gap: "var(--space-2)" }}>
                    <input
                      type="checkbox"
                      data-connector-grant={one}
                      checked={service.grants.includes(one)}
                      onChange={(event) =>
                        onAllowed(service.name, {
                          abilities: service.abilities,
                          grants: CONSENT_KINDS.filter((kept) =>
                            kept === one ? event.target.checked : service.grants.includes(kept),
                          ),
                        })
                      }
                    />
                    <span>{KIND_WORDS[one]()}</span>
                  </label>
                ))}
              </fieldset>
              <p className="fm-integrations-door-note">
                {service.lastUsedAt === undefined
                  ? m.settingsConnectorNeverUsed()
                  : m.settingsConnectorLastUsed({
                      when: formatDateTime(service.lastUsedAt, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }),
                    })}
              </p>
            </>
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
