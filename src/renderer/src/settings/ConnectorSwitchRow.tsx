import { useEffect } from "react";
import { Switch } from "../design";
import { SettingError } from "./settingRows";
import { useSettingSave } from "./useSettingSave";
import "./fork_switchRow.css";

/**
 * One on-or-off row at the top of Connected services (Let programs zoom your
 * windows, Let programs read and finish many cards at once), on until the
 * person turns it off. `data-connector-<name>` carries its state.
 */
export function ConnectorSwitchRowView({
  name,
  on,
  title,
  note,
  error,
  onChange,
}: {
  name: string;
  on: boolean;
  title: string;
  note: string;
  /** Why the last press was not kept. */
  error?: string | null;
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
        <SettingError error={error} surface={`connector-${name}`} />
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
  const save = useSettingSave(read);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `changed` only says when to read again
  useEffect(() => {
    void save.refresh();
  }, [changed, save.refresh]);
  if (!save.value) return null;
  return (
    <ConnectorSwitchRowView
      name={name}
      on={save.value.on}
      title={title}
      note={note}
      error={save.error}
      onChange={(on) =>
        void save.save(
          () => set(on),
          () => ({ on }),
        )
      }
    />
  );
}
