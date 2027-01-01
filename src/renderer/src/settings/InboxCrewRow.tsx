import { INBOX_WORDS } from "@shared/integrations";
import { useEffect } from "react";
import { Switch } from "../design";
import { SettingError } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/**
 * Let the crew run it, under the Infinitary command while it is on
 * (docs/axi-commands.md, "The crew's programs"): the captain's own switch
 * for programs a crewmate starts, which may then read, watch and leave
 * notes, never act as the captain. It reads the switch again whenever the
 * Integrations view changes, since every change to it pushes that view. A
 * home without the switch answers nothing, and the row stays away.
 */
export function InboxCrewRow({ changed }: { changed: unknown }) {
  const save = useSettingSave(() => window.infinitary.integrations.commandCrew());
  // biome-ignore lint/correctness/useExhaustiveDependencies: `changed` is the Integrations view this box drew from, and a new one reads again
  useEffect(() => {
    void save.refresh();
  }, [changed, save.refresh]);
  const crew = save.value;
  if (crew === null) return null;
  const turn = (on: boolean) =>
    void save.save(
      () => window.infinitary.integrations.setCommandCrew(on),
      (view) => ({ ...view, on }),
    );
  return (
    <div className="fm-integrations-inbox-crew" data-inbox-crew={crew.on ? "on" : "off"}>
      <div>
        <div className="fm-integrations-inbox-crew-title">{INBOX_WORDS.crew}</div>
        <p className="fm-integrations-door-note">{INBOX_WORDS.crewNote}</p>
        <SettingError error={save.error} surface="inbox-crew" />
      </div>
      <Switch checked={crew.on} aria-label={INBOX_WORDS.crew} onChange={turn} />
    </div>
  );
}
