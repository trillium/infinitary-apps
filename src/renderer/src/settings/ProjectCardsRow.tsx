import * as m from "@shared/i18n/messages.generated";
import { useState } from "react";
import { Switch } from "../design";
import { saveProjectCards, useProjectCards } from "../projects/projectCardsState";
import { SettingRow } from "./settingRows";

/** Settings → General's Project cards switch (docs/project-cards.md): on by default, a row of its own. */
export function ProjectCardsRow() {
  const view = useProjectCards();
  const [error, setError] = useState<string | null>(null);
  const write = (enabled: boolean) => {
    setError(null);
    void saveProjectCards({ enabled }).catch((failure: unknown) =>
      setError(failure instanceof Error ? failure.message : String(failure)),
    );
  };
  return (
    <SettingRow
      id="project-cards"
      error={error ?? view.refused}
      title={m.settingsGeneralProjectCards()}
      description={m.settingsGeneralProjectCardsDescription()}
      control={
        <Switch
          aria-label={m.settingsGeneralProjectCards()}
          checked={view.read && view.settings.enabled}
          disabled={!view.read}
          onChange={write}
        />
      }
    />
  );
}
