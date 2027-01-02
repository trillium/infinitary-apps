import type { CardTerminal } from "@shared/fork_cardCommands";
import * as m from "@shared/i18n/messages.generated";
import { useEffect } from "react";
import { GroupedPills, Switch } from "../design";
import { SectionLabel, SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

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
 * and the group stays away. Each press shows at once and goes back, with the
 * home's reason beside its control, when the home refuses it
 * (primitives/predicted-changes.md, "A saved view in Settings").
 */
export function CardCommandsGroup() {
  const save = useSettingSave(() => window.infinitary.devices.cardCommands());
  useEffect(() => {
    void save.refresh();
  }, [save.refresh]);
  const view = save.value;
  if (!view) return null;
  const { devices } = window.infinitary;
  return (
    <div data-card-commands={view.on ? "on" : "off"}>
      <SectionLabel>{m.settingsCardCommands()}</SectionLabel>
      <div className="fm-devices-box">
        <SettingRow
          id="card-commands"
          title={m.settingsCardCommandsOn()}
          description={m.settingsCardCommandsNote()}
          error={save.error}
          control={
            <Switch
              checked={view.on}
              aria-label={m.settingsCardCommandsOn()}
              onChange={(on) =>
                void save.save(
                  () => devices.setCardCommands({ on }),
                  (drawn) => ({ ...drawn, on }),
                )
              }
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
              error={save.errors?.[computer.id]}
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
                  onChange={(terminal) =>
                    void save.save(
                      () => devices.setCardCommands({ computer: computer.id, terminal }),
                      (drawn) => ({
                        ...drawn,
                        computers: drawn.computers.map((row) =>
                          row.id === computer.id ? { ...row, terminal } : row,
                        ),
                      }),
                      computer.id,
                    )
                  }
                />
              }
            />
          ))}
      </div>
    </div>
  );
}
