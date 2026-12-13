import {
  CONNECTOR_ABILITIES,
  CONSENT_KINDS,
  type ConnectorAbility,
  type ConnectorNetworkView,
  type ConnectorServiceView,
  type ConnectorTick,
  connectorNameSchema,
} from "@shared/connector";
import { ABILITY_WORDS, KIND_WORDS } from "@shared/connectorWords";
import { formatDateTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { INBOX_WORDS, type IntegrationsView } from "@shared/integrations";
import { SCREENS } from "@shared/screens";
import type { ProjectView } from "@shared/tasks";
import { useEffect, useState } from "react";
import { useCopyCode } from "../accounts/CopyCode";
import { Button, Input, Switch } from "../design";

/**
 * The name Make a key is waiting on the captain's Allow for. The card is answered outside
 * Settings, which closes this box, so the wait outlives it for as long as the window does.
 */
let keyAwaited: string | undefined;

/** Read when pressed, so a render outside the window (a test's) never reaches for it. */
const integrationsApi = () => window.infinitary.integrations;

/** The line under a service's name; null when the ticks say it all. */
function stateWords(service: ConnectorServiceView, ticks: boolean): string | null {
  if (service.state === "pending") return m.settingsConnectorWaiting();
  if (service.state === "refused") return m.settingsConnectorRefused();
  if (service.paused) return m.settingsConnectorPaused();
  return ticks ? null : service.abilities.map((one) => ABILITY_WORDS[one]()).join(" · ");
}

/**
 * The services connected through `infinitary-axi mcp` (docs/connector.md):
 * what each may do and press as ticks, when it last asked, Pause and Remove. Nothing shows
 * until a service has connected; each press hands back the Integrations
 * tab's new view.
 */
export function ConnectorsSection(props: {
  services: readonly ConnectorServiceView[] | undefined;
  network?: ConnectorNetworkView;
  onView: (view: IntegrationsView) => void;
}) {
  // A home built before `connector-allowed` refuses the request, so its ticks stay read-only words.
  const [homeChanges, setHomeChanges] = useState<readonly string[]>([]);
  const [projects, setProjects] = useState<readonly Pick<ProjectView, "id" | "name">[]>([]);
  useEffect(() => {
    let live = true;
    void window.infinitary.projects
      .list()
      .then((list) => {
        if (live) setProjects(list.filter((one) => !one.archived));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    let live = true;
    void window.infinitary.app
      .healthcheck()
      .then((home) => {
        if (live) setHomeChanges(home.changes ?? []);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return (
    <ConnectorsSectionView
      {...props}
      homeTakesTicks={homeChanges.includes("connector-allowed")}
      projects={homeChanges.includes(CLIENT_PROJECT_CHANGE) ? projects : undefined}
      abilities={abilitiesToTick(homeChanges)}
    />
  );
}

/** The contract change a home lists once it takes a project limit as a tick (`connector-client-project.md`). */
const CLIENT_PROJECT_CHANGE = "connector-client-project";

/** The abilities a home takes a tick of: its schema refuses `screens` until it keeps screens (docs/screens.md). */
export function abilitiesToTick(homeChanges: readonly string[]): readonly ConnectorAbility[] {
  return CONNECTOR_ABILITIES.filter((one) => one !== "screens" || homeChanges.includes(SCREENS));
}

export function ConnectorsSectionView({
  services,
  network,
  onView,
  homeTakesTicks,
  abilities,
  projects,
}: {
  services: readonly ConnectorServiceView[] | undefined;
  network?: ConnectorNetworkView;
  onView: (view: IntegrationsView) => void;
  homeTakesTicks: boolean;
  abilities: readonly ConnectorAbility[];
  /** The projects a service can be limited to; absent when the home takes no project limit. */
  projects?: readonly Pick<ProjectView, "id" | "name">[];
}) {
  const onPause = (name: string, paused: boolean) =>
    void integrationsApi().pauseConnector(name, paused).then(onView);
  const onTick = (name: string, tick: ConnectorTick) =>
    void integrationsApi().setConnectorAllowed(name, tick).then(onView);
  const onRemove = (name: string) => void integrationsApi().removeConnector(name).then(onView);
  const onNetwork = (on: boolean) => void integrationsApi().setConnectorNetwork(on).then(onView);
  const [keyName, setKeyName] = useState("");
  const [shown, setShown] = useState<{ service: string; key: string } | undefined>();
  // A new name's key waits for the captain's Allow on its card, then is made once.
  const [waitingFor, setWaitingForState] = useState<string | undefined>(keyAwaited);
  const setWaitingFor = (name: string | undefined) => {
    keyAwaited = name;
    setWaitingForState(name);
  };
  const nameOk = connectorNameSchema.safeParse(keyName).success;
  const askKey = (name: string) =>
    void integrationsApi()
      .makeConnectorKey(name)
      .then((made) => {
        void integrationsApi().list().then(onView);
        if (made.key) {
          setShown({ service: name, key: made.key });
          setWaitingFor(undefined);
        } else setWaitingFor(name);
      });
  const makeKey = () => {
    if (!nameOk) return;
    askKey(keyName);
    setKeyName("");
  };
  const waitingState = services?.find((one) => one.name === waitingFor)?.state;
  useEffect(() => {
    if (!waitingFor) return;
    // Settings opens on an empty view until the list arrives; a missing list is not a removed service.
    if (waitingState === "pending" || (!services && !network)) return;
    // Cleared first, so a second render before the answer arrives asks for no second key.
    keyAwaited = undefined;
    setWaitingForState(undefined);
    if (waitingState === "connected")
      void integrationsApi()
        .makeConnectorKey(waitingFor)
        .then((made) => {
          if (made.key) setShown({ service: waitingFor, key: made.key });
          void integrationsApi().list().then(onView);
        });
  }, [waitingFor, waitingState, services, network, onView]);
  if (!services?.length && !network) return null;
  return (
    <div className="fm-forges-box fm-integrations-inbox" data-connectors-section="">
      <div className="fm-integrations-inbox-title">{m.settingsConnectorTitle()}</div>
      <p className="fm-integrations-door-lead">{m.settingsConnectorIntro()}</p>
      {network && (
        <div className="fm-integrations-door" data-connector-network="">
          <div className="fm-integrations-door-line">
            <span>{m.settingsConnectorNetworkSwitch()}</span>
            <Switch
              checked={network.on}
              aria-label={m.settingsConnectorNetworkSwitch()}
              onChange={onNetwork}
            />
          </div>
          <p className="fm-integrations-door-note">
            {m.settingsConnectorNetworkLead({ port: String(network.port) })}
          </p>
          {network.on && (
            <p className="fm-integrations-door-note" data-connector-listening={network.listening}>
              {network.listening
                ? m.settingsConnectorNetworkListening({ port: String(network.port) })
                : m.settingsConnectorNetworkFailed({
                    port: String(network.port),
                    reason: network.error ?? "",
                  })}
            </p>
          )}
          {network.on && (
            <div className="fm-integrations-door-line">
              <div style={{ flex: 1, minWidth: 160 }}>
                <Input
                  mono
                  value={keyName}
                  placeholder={m.settingsConnectorKeyName()}
                  aria-label={m.settingsConnectorKeyName()}
                  autoComplete="off"
                  onChange={(event) => setKeyName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") makeKey();
                  }}
                />
              </div>
              <Button variant="secondary" size="sm" disabled={!nameOk} onClick={makeKey}>
                {m.settingsConnectorKeyMake()}
              </Button>
            </div>
          )}
          {waitingFor && (
            <p className="fm-integrations-door-note" data-connector-key-waiting="">
              <code>{waitingFor}</code> {m.settingsConnectorWaiting()}
            </p>
          )}
          {shown && <ShownKey shown={shown} onDone={() => setShown(undefined)} />}
        </div>
      )}
      {services?.map((service) => (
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
          {stateWords(service, homeTakesTicks) !== null && (
            <p className="fm-integrations-door-note" data-connector-state={service.state}>
              {stateWords(service, homeTakesTicks)}
            </p>
          )}
          {service.state === "connected" && homeTakesTicks && projects && (
            <label className="fm-connector-tick" data-connector-project="">
              <span>{m.settingsConnectorProject()}</span>
              <select
                value={service.project ?? ""}
                onChange={(event) => onTick(service.name, { project: event.target.value || null })}
              >
                <option value="">{m.settingsConnectorProjectNone()}</option>
                {service.project && !projects.some((one) => one.id === service.project) && (
                  <option value={service.project}>{service.project}</option>
                )}
                {projects.map((one) => (
                  <option key={one.id} value={one.id}>
                    {one.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {service.state === "connected" && service.project !== undefined && (
            <p className="fm-integrations-door-note" data-connector-client="">
              {m.settingsConnectorClientOf({
                project:
                  projects?.find((one) => one.id === service.project)?.name ?? service.project,
                service: service.name,
              })}
            </p>
          )}
          {service.state === "connected" && homeTakesTicks && service.project === undefined && (
            <>
              <fieldset className="fm-connector-ticks" data-connector-abilities="">
                <legend className="fm-integrations-door-note">
                  {m.settingsConnectorCardMay()}
                </legend>
                {abilities.map((one) => (
                  <label key={one} className="fm-connector-tick">
                    <input
                      type="checkbox"
                      data-connector-ability={one}
                      checked={service.abilities.includes(one)}
                      onChange={(event) =>
                        onTick(service.name, { ability: one, on: event.target.checked })
                      }
                    />
                    <span>{ABILITY_WORDS[one]()}</span>
                  </label>
                ))}
              </fieldset>
              <fieldset className="fm-connector-ticks" data-connector-grants="">
                <legend className="fm-integrations-door-note">
                  {m.settingsConnectorCardPress()}
                </legend>
                {CONSENT_KINDS.map((one) => (
                  <label key={one} className="fm-connector-tick">
                    <input
                      type="checkbox"
                      data-connector-grant={one}
                      checked={service.grants.includes(one)}
                      onChange={(event) =>
                        onTick(service.name, { grant: one, on: event.target.checked })
                      }
                    />
                    <span>{KIND_WORDS[one]()}</span>
                  </label>
                ))}
              </fieldset>
            </>
          )}
          {service.state === "connected" && (
            <p className="fm-integrations-door-note" data-connector-use="">
              {!homeTakesTicks &&
                `${
                  service.grants.length > 0
                    ? m.settingsConnectorGrants({
                        kinds: service.grants.map((one) => KIND_WORDS[one]()).join(" · "),
                      })
                    : m.settingsConnectorNoGrants()
                } · `}
              {service.keys ? `${m.settingsConnectorKeys({ count: String(service.keys) })} · ` : ""}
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

/** A key's one showing: the key, Copy and Done. */
function ShownKey({
  shown,
  onDone,
}: {
  shown: { service: string; key: string };
  onDone: () => void;
}) {
  const { state, copy, status } = useCopyCode(shown.key, true);
  return (
    <div data-connector-key="">
      <p className="fm-integrations-door-note">
        {m.settingsConnectorKeyShown({ service: shown.service })}
      </p>
      <code style={{ userSelect: "all", wordBreak: "break-all" }}>{shown.key}</code>{" "}
      <Button
        variant="secondary"
        size="sm"
        pending={state === "copying"}
        pendingLabel={m.settingsIntegrationsCopying()}
        onClick={() => void copy()}
      >
        {INBOX_WORDS.copy}
      </Button>
      {status}{" "}
      <Button variant="secondary" size="sm" onClick={onDone}>
        {m.settingsConnectorKeyDone()}
      </Button>
    </div>
  );
}
