import {
  VOICE_SERVICE_FILTERS,
  type VoiceServiceFilter,
  type VoiceServiceSettings,
} from "@shared/fork_voiceService";
import * as m from "@shared/i18n/messages.generated";
import { useEffect, useState } from "react";
import { Input, Switch } from "../design";
import { GroupedPills } from "../design/core/GroupedPills";
import { SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

const FILTER_WORDS: Record<VoiceServiceFilter, () => string> = {
  service: m.forkVoiceServiceFilterService,
  on: m.forkVoiceServiceFilterOn,
  off: m.forkVoiceServiceFilterOff,
};

/**
 * Calls through the person's own voice service (docs/fork_voice-service.md):
 * its switch and address, and what its calls do with the microphone's filter.
 * A home too old for it answers nothing, so a window that controls one draws no row.
 */
export function ForkVoiceServiceRow() {
  const save = useSettingSave(() => window.infinitary.voiceService.get());
  const [typed, setTyped] = useState<string | null>(null);
  useEffect(() => {
    void save.refresh();
  }, [save.refresh]);
  if (save.value === null) return null;
  const { on, address, filter } = save.value;
  const shown = typed ?? address;
  const set = (change: Partial<VoiceServiceSettings>) =>
    void save
      .save(() => window.infinitary.voiceService.set({ on, address: shown, filter, ...change }))
      .then((kept) => kept && setTyped(null));
  return (
    <>
      <SettingRow
        id="voice-service"
        error={save.error}
        title={m.forkVoiceServiceTitle()}
        description={m.forkVoiceServiceDescription()}
        control={
          <Switch
            aria-label={m.forkVoiceServiceTitle()}
            checked={on}
            disabled={save.saving}
            onChange={(next) => set({ on: next })}
          />
        }
        below={
          <Input
            mono
            aria-label={m.forkVoiceServiceAddress()}
            // i18n-exempt: an address's form, not words
            placeholder="wss://computer.example.ts.net:4398/outside"
            value={shown}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") set({});
            }}
            onBlur={() => {
              if (typed !== null && typed !== address) set({});
            }}
            style={{ width: "100%" }}
          />
        }
      />
      <SettingRow
        id="voice-service-filter"
        title={m.forkVoiceServiceFilterTitle()}
        description={m.forkVoiceServiceFilterDescription()}
        control={
          <GroupedPills
            name={m.forkVoiceServiceFilterTitle()}
            htmlName="voice-service-filter"
            value={filter}
            options={VOICE_SERVICE_FILTERS.map((value) => ({
              value,
              label: FILTER_WORDS[value](),
            }))}
            disabled={save.saving}
            onChange={(next) => set({ filter: next })}
          />
        }
      />
    </>
  );
}
