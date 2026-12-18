import {
  CONNECTOR_ABILITIES,
  CONNECTOR_ADMIN,
  CONNECTOR_EVERY_BUTTON,
  CONSENT_KINDS,
  type ConnectorAbility,
  type ConnectorServiceView,
  type ConnectorTick,
  type ConsentKind,
  EVERY_BUTTON_KINDS,
  OWN_CHOICE_KINDS,
} from "@shared/connector";
import { ABILITY_WORDS, KIND_WORDS } from "@shared/connectorWords";
import { formatDateTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { IntegrationsView } from "@shared/integrations";
import { SCREENS } from "@shared/screens";
import type { ProjectView } from "@shared/tasks";
import { WINDOW_RUN_SCREENS_CHANGE } from "@shared/windowRun";
import { useEffect, useState } from "react";
import { copyText } from "../clipboard";
import { Button, useRestLabel } from "../design";
import { ConnectorBatchRow } from "./ConnectorBatchRow";
import { ConnectorSwitchRowView } from "./ConnectorSwitchRow";
import { ConnectorZoomRow } from "./ConnectorZoomRow";

/** The line under a service's name; null when the ticks say it all. */
function stateWords(service: ConnectorServiceView, ticks: boolean): string | null {
  if (service.state === "pending") return m.settingsConnectorWaiting();
  if (service.state === "refused") return m.settingsConnectorRefused();
  if (service.paused) return m.settingsConnectorPaused();
  return ticks ? null : service.abilities.map((one) => ABILITY_WORDS[one]()).join(" · ");
}

/** The captain's switch for admin programs as a row draws it, and the press that turns it. */
export type AdminsSwitch = { on: boolean; onTurn: (on: boolean) => void };

/**
 * Let programs allow other programs (docs/connector.md, "Turning admin
 * programs off"), read again whenever the services are, since every change to
 * it pushes that list. Undefined until it is read, and on a home without it,
 * which answers nothing.
 */
function useAdminsSwitch(changed: unknown): AdminsSwitch | undefined {
  const [on, setOn] = useState<boolean>();
  useEffect(() => {
    let live = true;
    // `changed` is the list this box drew from: a new one reads again.
    void changed;
    window.infinitary.integrations.adminPrograms().then(
      (read) => live && setOn(read.on),
      () => live && setOn(undefined),
    );
    return () => {
      live = false;
    };
  }, [changed]);
  if (on === undefined) return undefined;
  const { integrations } = window.infinitary;
  return {
    on,
    // A press that fails reads the switch again, so it never shows a state it is not in.
    onTurn: (next) =>
      void integrations
        .setAdminPrograms(next)
        .catch(() => integrations.adminPrograms())
        .then((read) => setOn(read.on))
        .catch(() => {}),
  };
}

/**
 * The services connected through `infinitary-axi mcp` (docs/connector.md):
 * what each may do and press as ticks, when it last asked, Pause and Remove. Nothing shows
 * until a service has connected; each press hands back the Integrations
 * tab's new view.
 */
export function ConnectorsSection(props: {
  services: readonly ConnectorServiceView[] | undefined;
  onView: (view: IntegrationsView) => void;
}) {
  // A home built before `connector-allowed` refuses the request, so its ticks stay read-only words.
  const [homeChanges, setHomeChanges] = useState<readonly string[]>([]);
  const [projects, setProjects] = useState<readonly Pick<ProjectView, "id" | "name">[]>([]);
  const admins = useAdminsSwitch(props.services);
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
      answerPage={homeChanges.includes(ANSWER_PAGE_CHANGE)}
      askSwitch={homeChanges.includes(ASK_ON_REFUSAL_CHANGE)}
      everythingSwitch={homeChanges.includes(ALLOW_EVERYTHING_CHANGE)}
      abilities={abilitiesToTick(homeChanges)}
      kinds={kindsToTick(homeChanges)}
      admins={admins}
    />
  );
}

/** The contract change a home lists once it takes a project limit as a tick (`connector-client-project.md`). */
const CLIENT_PROJECT_CHANGE = "connector-client-project";

/** The contract change a home lists once it keeps a client's answer page (`connector-answer-page.md`). */
const ANSWER_PAGE_CHANGE = "connector-answer-page";

/** The contract change a home lists once it takes the switch for the card a refused press raises (`connector-ask-on-refusal.md`). */
const ASK_ON_REFUSAL_CHANGE = "connector-ask-on-refusal";

/** The contract change a home lists once it takes the Allow everything tick (`connector-allow-everything.md`). */
const ALLOW_EVERYTHING_CHANGE = "connector-allow-everything";

/**
 * The abilities a home takes a tick of: its schema refuses `screens` until it keeps screens
 * (docs/screens.md), and `commands` until it runs window commands on screens (docs/keyboard.md).
 */
export function abilitiesToTick(homeChanges: readonly string[]): readonly ConnectorAbility[] {
  const newer: Partial<Record<ConnectorAbility, string>> = {
    screens: SCREENS,
    commands: WINDOW_RUN_SCREENS_CHANGE,
  };
  return CONNECTOR_ABILITIES.filter((one) => {
    const change = newer[one];
    return change === undefined || homeChanges.includes(change);
  });
}

/** The consents a home takes a tick of: one from before a contract change refuses the kinds that came with it. */
export function kindsToTick(homeChanges: readonly string[]): readonly ConsentKind[] {
  const unknown: readonly ConsentKind[] = [
    ...(homeChanges.includes(CONNECTOR_EVERY_BUTTON) ? [] : EVERY_BUTTON_KINDS),
    ...(homeChanges.includes(CONNECTOR_ADMIN) ? [] : OWN_CHOICE_KINDS),
  ];
  return CONSENT_KINDS.filter((one) => !unknown.includes(one));
}

export function ConnectorsSectionView({
  services,
  onView,
  homeTakesTicks,
  abilities,
  kinds,
  projects,
  answerPage = false,
  askSwitch = false,
  everythingSwitch = false,
  admins,
}: {
  services: readonly ConnectorServiceView[] | undefined;
  onView: (view: IntegrationsView) => void;
  homeTakesTicks: boolean;
  abilities: readonly ConnectorAbility[];
  kinds: readonly ConsentKind[];
  /** The projects a service can be limited to; absent when the home takes no project limit. */
  projects?: readonly Pick<ProjectView, "id" | "name">[];
  /** The home keeps an answer page for a client. */
  answerPage?: boolean;
  /** The home takes the switch for the card a refused press raises. */
  askSwitch?: boolean;
  /** The home takes the Allow everything tick. */
  everythingSwitch?: boolean;
  /** The switch for admin programs; absent on a home that keeps none, where admins are always on. */
  admins?: AdminsSwitch;
}) {
  if (!services?.length) return null;
  const onPause = (name: string, paused: boolean) =>
    void window.infinitary.integrations.pauseConnector(name, paused).then(onView);
  const onTick = (name: string, tick: ConnectorTick) =>
    void window.infinitary.integrations.setConnectorAllowed(name, tick).then(onView);
  const onRemove = (name: string) =>
    void window.infinitary.integrations.removeConnector(name).then(onView);
  return (
    <div className="fm-forges-box fm-integrations-inbox" data-connectors-section="">
      <div className="fm-integrations-inbox-title">{m.settingsConnectorTitle()}</div>
      <p className="fm-integrations-door-lead">{m.settingsConnectorIntro()}</p>
      <ConnectorZoomRow changed={services} />
      <ConnectorBatchRow changed={services} />
      {admins && (
        <ConnectorSwitchRowView
          name="admins"
          on={admins.on}
          title={m.settingsConnectorAdmins()}
          note={m.settingsConnectorAdminsNote()}
          onChange={admins.onTurn}
        />
      )}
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
          {service.state === "connected" && answerPage && service.project !== undefined && (
            <AnswerPageRow service={service} onView={onView} />
          )}
          {service.state === "connected" && homeTakesTicks && service.project === undefined && (
            <>
              {everythingSwitch && (
                <>
                  <label className="fm-connector-tick" data-connector-everything="">
                    <input
                      type="checkbox"
                      checked={service.everything === true}
                      onChange={(event) =>
                        onTick(service.name, { everything: event.target.checked })
                      }
                    />
                    <span>{m.settingsConnectorEverything()}</span>
                  </label>
                  {service.everything === true && (
                    <p className="fm-integrations-door-note" data-connector-covered="">
                      {m.settingsConnectorEverythingCovered()}
                    </p>
                  )}
                </>
              )}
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
                {kinds.map((one) => (
                  <GrantTick
                    key={one}
                    kind={one}
                    held={service.grants.includes(one)}
                    inert={
                      one === "connector" && admins?.on === false
                        ? m.settingsConnectorAdminsTickOff({
                            setting: m.settingsConnectorAdmins(),
                          })
                        : undefined
                    }
                    onTick={(on) => onTick(service.name, { grant: one, on })}
                  />
                ))}
              </fieldset>
              {askSwitch && (
                <label className="fm-connector-tick" data-connector-asks="">
                  <input
                    type="checkbox"
                    checked={service.asks !== false}
                    onChange={(event) => onTick(service.name, { asks: event.target.checked })}
                  />
                  <span>{m.settingsConnectorAsks()}</span>
                </label>
              )}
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

/**
 * One consent's tick. While it has no effect, for the reason `inert` gives, a
 * held one can still be cleared and one not held is marked off: a Tab stop
 * that does nothing (docs/keyboard.md, "Facts shown on rest").
 */
function GrantTick({
  kind,
  held,
  inert,
  onTick,
}: {
  kind: ConsentKind;
  held: boolean;
  inert: string | undefined;
  onTick: (on: boolean) => void;
}) {
  const rest = useRestLabel(inert, { fact: true });
  const off = inert !== undefined && !held;
  return (
    <label className="fm-connector-tick" data-inert={inert === undefined ? undefined : ""}>
      <input
        type="checkbox"
        data-connector-grant={kind}
        checked={held}
        aria-disabled={off || undefined}
        aria-description={inert}
        {...rest}
        onChange={(event) => {
          if (!off) onTick(event.target.checked);
        }}
      />
      <span>{KIND_WORDS[kind]()}</span>
    </label>
  );
}

/**
 * A client's answer page (docs/connector.md, "A client's answer page"): make
 * its link, copy it again or end it. The address goes straight to the
 * clipboard, so the key is never drawn.
 */
function AnswerPageRow({
  service,
  onView,
}: {
  service: ConnectorServiceView;
  onView: (view: IntegrationsView) => void;
}) {
  const [base, setBase] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const copyAddress = (how: "make" | "copy") =>
    void window.infinitary.integrations
      .connectorAnswerLink(
        service.name,
        how,
        how === "make" && base.trim() ? base.trim() : undefined,
      )
      .then(async ({ address }) => {
        if (address === null) return setStatus(m.settingsConnectorAnswerFailed());
        await copyText(address);
        setStatus(m.settingsConnectorAnswerCopied());
      })
      .catch(() => setStatus(m.settingsConnectorAnswerFailed()))
      .then(() => window.infinitary.integrations.list())
      .then(onView)
      .catch(() => {});
  const end = () =>
    void window.infinitary.integrations
      .connectorAnswerLink(service.name, "remove")
      .then(() => setStatus(null))
      .then(() => window.infinitary.integrations.list())
      .then(onView)
      .catch(() => setStatus(m.settingsConnectorAnswerFailed()));
  return (
    <div className="fm-connector-answer" data-connector-answer={service.name}>
      <div className="fm-integrations-door-line">
        <span>{m.settingsConnectorAnswerPage()}</span>
        <span className="fm-integrations-door-buttons">
          {service.answerLink && (
            <Button variant="secondary" size="sm" onClick={() => copyAddress("copy")}>
              {m.settingsConnectorAnswerCopy()}
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => copyAddress("make")}>
            {service.answerLink ? m.settingsConnectorAnswerNew() : m.settingsConnectorAnswerMake()}
          </Button>
          {service.answerLink && (
            <Button variant="secondary" size="sm" onClick={end}>
              {m.settingsConnectorAnswerEnd()}
            </Button>
          )}
        </span>
      </div>
      <label className="fm-connector-tick">
        <span>{m.settingsConnectorAnswerBase()}</span>
        <input type="url" value={base} onChange={(event) => setBase(event.target.value)} />
      </label>
      <p className="fm-integrations-door-note">{m.settingsConnectorAnswerNote()}</p>
      {status && (
        <p className="fm-integrations-door-note" role="status">
          {status}
        </p>
      )}
    </div>
  );
}
