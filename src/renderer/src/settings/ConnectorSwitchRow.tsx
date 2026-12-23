import type { ConnectorSwitch } from "@shared/connectorSwitch";
import { useEffect, useState } from "react";
import { Switch } from "../design";

/**
 * One of the default-on switches at the top of Connected services, such as
 * Let programs zoom your windows or Let programs read the first mate's
 * status: whether a connected program may do one thing. On until the person
 * turns it off. It reads the switch again whenever the list of services
 * changes; a home without the switch refuses the read, and the row stays away.
 */
export function ConnectorSwitchRow({
  changed,
  name,
  title,
  note,
  read,
  set,
}: {
  changed: unknown;
  /** The row's `data-connector-<name>` attribute. */
  name: string;
  title: string;
  note: string;
  read: () => Promise<ConnectorSwitch>;
  set: (on: boolean) => Promise<ConnectorSwitch>;
}) {
  const [state, setState] = useState<ConnectorSwitch | null>(null);
  useEffect(() => {
    let live = true;
    // `changed` is the list of services this row drew beside: a new one reads again.
    void changed;
    read().then(
      (kept) => live && setState(kept),
      () => live && setState(null),
    );
    return () => {
      live = false;
    };
  }, [changed, read]);
  if (!state) return null;
  // A press that fails reads the switch again, so it never shows a state it is not in.
  const turn = (on: boolean) => set(on).then(setState, () => read().then(setState));
  return (
    <div
      className="fm-integrations-inbox-crew"
      {...{ [`data-connector-${name}`]: state.on ? "on" : "off" }}
    >
      <div>
        <div className="fm-integrations-inbox-crew-title">{title}</div>
        <p className="fm-integrations-door-note">{note}</p>
      </div>
      <Switch checked={state.on} aria-label={title} onChange={turn} />
    </div>
  );
}
