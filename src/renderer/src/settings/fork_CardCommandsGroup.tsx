import type { CardCommandsView, CardTerminal } from "@shared/fork_cardCommands";
import * as m from "@shared/i18n/messages.generated";
import { useEffect, useState } from "react";
import { GroupedPills, Switch } from "../design";
import { SectionLabel, SettingRow } from "./settingRows";

const TERMINAL_WORDS: Record<CardTerminal, () => string> = {
  herdr: () => m.settingsCardCommandsHerdr(),
  wezterm: () => m.settingsCardCommandsWezterm(),
  iterm: () => m.settingsCardCommandsIterm(),
  system: () => m.settingsCardCommandsSystem(),
};

/**
 * Card commands, in Settings, Devices (docs/required-actions.md, "Run on a
 * computer from any window"): the switch on a step card's Run on a computer,
 * and the terminal each computer opens it in, out of those it has. The home
 * answers each computer's terminals again whenever the tab draws, so a
 * terminal installed since shows. A home without the group refuses the read,
 * and the group stays away.
 */
export function CardCommandsGroup() {
  const [view, setView] = useState<CardCommandsView | null>(null);
  useEffect(() => {
    let live = true;
    window.infinitary.devices.cardCommands().then(
      (read) => live && setView(read),
      () => live && setView(null),
    );
    return () => {
      live = false;
    };
  }, []);
  if (!view) return null;
  const { devices } = window.infinitary;
  // A press that fails reads the group again, so it never shows a state it is not in.
  const change = (next: Parameters<typeof devices.setCardCommands>[0]) =>
    devices.setCardCommands(next).then(setView, () => devices.cardCommands().then(setView));
  return (
    <div data-card-commands={view.on ? "on" : "off"}>
      <SectionLabel>{m.settingsCardCommands()}</SectionLabel>
      <div className="fm-devices-box">
        <SettingRow
          id="card-commands"
          title={m.settingsCardCommandsOn()}
          description={m.settingsCardCommandsNote()}
          control={
            <Switch
              checked={view.on}
              aria-label={m.settingsCardCommandsOn()}
              onChange={(on) => change({ on })}
            />
          }
        />
        {view.on &&
          view.computers.map((computer) => (
            <SettingRow
              key={computer.id}
              id={`card-commands-terminal-${computer.id}`}
              title={m.settingsCardCommandsTerminal({ computer: computer.name })}
              description={
                !computer.connected
                  ? m.settingsCardCommandsOffline()
                  : !computer.current
                    ? m.settingsCardCommandsOlder()
                    : ""
              }
              control={
                <GroupedPills
                  name={m.settingsCardCommandsTerminal({ computer: computer.name })}
                  htmlName={`card-commands-terminal-${computer.id}`}
                  value={computer.terminal}
                  disabled={!computer.connected || !computer.current}
                  options={computer.installed.map((terminal) => ({
                    value: terminal,
                    label: TERMINAL_WORDS[terminal](),
                  }))}
                  onChange={(terminal) => change({ computer: computer.id, terminal })}
                />
              }
            />
          ))}
      </div>
    </div>
  );
}
