import { useEffect, useState } from "react";
import { Switch } from "../design";

/**
 * One on-or-off row at the top of Connected services (Let programs zoom your
 * windows, Let programs read and finish many cards at once, Let programs allow
 * other programs), on until the person turns it off. `data-connector-<name>`
 * carries its state.
 */
export function ConnectorSwitchRowView({
  name,
  on,
  title,
  note,
  onChange,
}: {
  name: string;
  on: boolean;
  title: string;
  note: string;
  onChange: (on: boolean) => void;
}) {
  return (
    <div
      className="fm-integrations-inbox-crew"
      {...{ [`data-connector-${name}`]: on ? "on" : "off" }}
    >
      <div>
        <div className="fm-integrations-inbox-crew-title">{title}</div>
        <p className="fm-integrations-door-note">{note}</p>
      </div>
      <Switch checked={on} aria-label={title} onChange={onChange} />
    </div>
  );
}

/**
 * Reads the switch again whenever the list of services changes; a home
 * without the switch refuses the read, and the row stays away.
 */
export function ConnectorSwitchRow({
  name,
  title,
  note,
  changed,
  read,
  set,
}: {
  name: string;
  title: string;
  note: string;
  /** The list of services this row drew beside: a new one reads again. */
  changed: unknown;
  read: () => Promise<{ on: boolean }>;
  set: (on: boolean) => Promise<{ on: boolean }>;
}) {
  const [state, setState] = useState<{ on: boolean } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `changed` only says when to read again
  useEffect(() => {
    let live = true;
    read().then(
      (value) => live && setState(value),
      () => live && setState(null),
    );
    return () => {
      live = false;
    };
  }, [changed]);
  if (!state) return null;
  // A press that fails reads the switch again, so it never shows a state it is not in.
  const turn = (on: boolean) => set(on).then(setState, () => read().then(setState));
  return (
    <ConnectorSwitchRowView name={name} on={state.on} title={title} note={note} onChange={turn} />
  );
}
