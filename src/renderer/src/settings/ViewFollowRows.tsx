import * as m from "@shared/i18n/messages.generated";
import { useShellStore } from "../app/store";
import { Switch } from "../design";
import { ROW_GAP, SettingRow } from "./settingRows";

/**
 * Settings → Keyboard's two switches for voice tools that follow the view,
 * both on by default: the window's title naming the view and tab shown
 * (`../app/windowTitle.ts`), and Next tab and Previous tab stepping the
 * tabs of the area the keyboard is in (`../app/areaTabs.ts`). Each is this
 * computer's look, saved as its other appearance switches are.
 */
export function ViewFollowRows() {
  const titleOn = useShellStore((s) => s.windowTitleNamesView);
  const setTitleOn = useShellStore((s) => s.setWindowTitleNamesView);
  const tabsOn = useShellStore((s) => s.nextTabFollowsView);
  const setTabsOn = useShellStore((s) => s.setNextTabFollowsView);
  const error = useShellStore((s) => s.appearanceError);
  const errorOf = (choice: string) => (error?.choice === choice ? error.message : null);
  return (
    <div data-view-follow-settings="" style={{ marginBottom: ROW_GAP }}>
      <SettingRow
        id="window-title-names-view"
        error={errorOf("windowTitleNamesView")}
        title={m.settingsKeyboardWindowTitleNamesView()}
        description={m.settingsKeyboardWindowTitleNamesViewDescription()}
        control={
          <Switch
            aria-label={m.settingsKeyboardWindowTitleNamesView()}
            checked={titleOn}
            onChange={setTitleOn}
          />
        }
      />
      <SettingRow
        id="next-tab-follows-view"
        error={errorOf("nextTabFollowsView")}
        title={m.settingsKeyboardNextTabFollowsView()}
        description={m.settingsKeyboardNextTabFollowsViewDescription()}
        control={
          <Switch
            aria-label={m.settingsKeyboardNextTabFollowsView()}
            checked={tabsOn}
            onChange={setTabsOn}
          />
        }
      />
    </div>
  );
}
