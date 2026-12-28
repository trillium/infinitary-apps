import { type CommandCrew, INBOX_WORDS } from "@shared/integrations";
import { useEffect, useState } from "react";
import { Switch } from "../design";

/**
 * Let the crew run it, under the Infinitary command while it is on
 * (docs/axi-commands.md, "The crew's programs"): the captain's own switch
 * for programs a crewmate starts, which may then read, watch and leave
 * notes, never act as the captain. It reads the switch again whenever the
 * Integrations view changes, since every change to it pushes that view. A
 * home without the switch answers nothing, and the row stays away.
 */
export function InboxCrewRow({ changed }: { changed: unknown }) {
  const [crew, setCrew] = useState<CommandCrew | "absent" | null>(null);
  useEffect(() => {
    let live = true;
    // `changed` is the Integrations view this box drew from: a new one reads again.
    void changed;
    window.infinitary.integrations.commandCrew().then(
      (read) => live && setCrew(read),
      () => live && setCrew("absent"),
    );
    return () => {
      live = false;
    };
  }, [changed]);
  if (crew === null || crew === "absent") return null;
  const turn = (on: boolean) => {
    // A press that fails reads the switch again, so it never shows a state it is not in.
    window.infinitary.integrations
      .setCommandCrew(on)
      .then(setCrew, () => window.infinitary.integrations.commandCrew().then(setCrew));
  };
  return (
    <div className="fm-integrations-inbox-crew" data-inbox-crew={crew.on ? "on" : "off"}>
      <div>
        <div className="fm-integrations-inbox-crew-title">{INBOX_WORDS.crew}</div>
        <p className="fm-integrations-door-note">{INBOX_WORDS.crewNote}</p>
      </div>
      <Switch checked={crew.on} aria-label={INBOX_WORDS.crew} onChange={turn} />
    </div>
  );
}
