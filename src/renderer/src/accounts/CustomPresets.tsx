import * as m from "@shared/i18n/messages.generated";
import { Button } from "../design";
import { CUSTOM_API_PRESETS, type CustomApiPreset } from "./customApiPresets";

/** The local servers' buttons above a new connection's name, and what the chosen one says. */
export function CustomPresets({
  chosen,
  disabled,
  onChoose,
}: {
  chosen: CustomApiPreset | undefined;
  disabled: boolean;
  onChoose: (preset: CustomApiPreset) => void;
}) {
  return (
    <div className="fm-custom-field" data-custom-presets>
      <fieldset className="fm-custom-presets">
        <legend className="fm-custom-hint">{m.accountsCustomApiPresetsLabel()}</legend>
        {CUSTOM_API_PRESETS.map((entry) => (
          <Button
            key={entry.id}
            variant="secondary"
            size="sm"
            data-custom-preset={entry.id}
            aria-pressed={chosen?.id === entry.id}
            disabled={disabled}
            onClick={() => onChoose(entry)}
          >
            {entry.name()}
          </Button>
        ))}
      </fieldset>
      {chosen && (
        <div data-custom-preset-notes>
          {chosen.addressNote && <p className="fm-custom-hint">{chosen.addressNote()}</p>}
          {chosen.sizesNote && <p className="fm-custom-hint">{chosen.sizesNote()}</p>}
          <p className="fm-custom-hint">{m.accountsCustomApiPresetLines()}</p>
        </div>
      )}
    </div>
  );
}
