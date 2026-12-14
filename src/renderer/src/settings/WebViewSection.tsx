import * as m from "@shared/i18n/messages.generated";
import type { WebViewReachChoice, WebViewState } from "@shared/webViewSetting";
import { useEffect, useState } from "react";
import { copyText } from "../clipboard";
import { Button, Switch } from "../design";
import { PhoneCode } from "./PhoneCode";
import { ROW_GAP, SECTION_GAP, SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";
import "./devices.css";

const WEB_VIEW_REACHES = ["watch", "full"] as const;

/** How long a copied link says so. */
const COPIED_MS = 2000;

/** The words under the switch: where it listens and what a page may do, or why it is not on. */
export function webViewWords(state: WebViewState): string {
  if (state.problem !== null) return m.settingsGeneralWebViewProblem({ reason: state.problem });
  if (!state.on) return m.settingsGeneralWebViewDescription();
  const addresses = state.addresses.join(", ");
  return state.reach === "full"
    ? m.settingsGeneralWebViewListeningFull({ addresses })
    : m.settingsGeneralWebViewListeningWatch({ addresses });
}

/** The address a link goes to, as a person reads it: the link's host and port. */
export function linkAddress(link: string): string {
  try {
    return new URL(link).host;
  } catch {
    return link;
  }
}

function LinkRow({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div data-web-view-link={link} style={{ display: "grid", gap: "var(--space-1)", minWidth: 0 }}>
      <div style={{ fontSize: "var(--text-sm)", color: "var(--fg-3)" }}>
        {m.settingsGeneralWebViewLinkFor({ address: linkAddress(link) })}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: "var(--space-3)", minWidth: 0 }}>
        <code
          style={{
            flex: 1,
            minWidth: 0,
            overflowWrap: "anywhere",
            fontSize: "var(--text-sm)",
            color: "var(--fg-2)",
          }}
        >
          {link}
        </code>
        <Button
          type="button"
          variant="secondary"
          onClick={() =>
            void copyText(link).then(
              () => setCopied(true),
              () => {},
            )
          }
        >
          {copied ? m.settingsGeneralWebViewCopied() : m.settingsGeneralWebViewCopy()}
        </Button>
      </div>
    </div>
  );
}

/**
 * Settings -> General's Web view (docs/web-view.md, "The setting"): the
 * switch that starts and stops the web view while the app runs, and, while it
 * listens, each link a person opens and a code for the one a phone reads. The
 * links hold the run's token, so they show here and nowhere a page can ask:
 * a browser page's own copy of the section finds the channels refused and
 * shows nothing.
 */
export function WebViewSection() {
  const save = useSettingSave(() => window.infinitary.webView.state());
  useEffect(() => {
    void save.refresh();
  }, [save.refresh]);
  // Refused to a browser page, which is the web view itself.
  if (save.value === null) return null;
  return (
    <WebViewSectionView
      state={save.value}
      saving={save.saving}
      error={save.error}
      onSwitch={(on) => void save.save(() => window.infinitary.webView.set(on))}
      onReach={(reach) => void save.save(() => window.infinitary.webView.setReach(reach))}
      onKeyless={(on) => void save.save(() => window.infinitary.webView.setKeyless(on))}
    />
  );
}

export function WebViewSectionView({
  state,
  saving,
  error,
  onSwitch,
  onReach,
  onKeyless,
}: {
  state: WebViewState;
  saving: boolean;
  error: string | null;
  onSwitch: (on: boolean) => void;
  onReach: (reach: WebViewReachChoice) => void;
  onKeyless: (on: boolean) => void;
}) {
  return (
    <div data-web-view="" style={{ marginTop: SECTION_GAP, display: "grid", gap: ROW_GAP }}>
      <SettingRow
        id="web-view"
        error={error}
        title={m.settingsGeneralWebView()}
        description={webViewWords(state)}
        detail={
          state.fromLaunch || state.beside ? (
            <div style={{ display: "grid", gap: "var(--space-1)" }}>
              {state.beside && (
                <div
                  data-web-view-beside=""
                  style={{ fontSize: "var(--text-sm)", color: "var(--fg-3)" }}
                >
                  {m.settingsGeneralWebViewBeside()}
                </div>
              )}
              {state.fromLaunch && (
                <div style={{ fontSize: "var(--text-sm)", color: "var(--fg-3)" }}>
                  {m.settingsGeneralWebViewLaunch()}
                </div>
              )}
            </div>
          ) : undefined
        }
        control={
          <Switch
            aria-label={m.settingsGeneralWebView()}
            checked={state.on}
            disabled={saving}
            onChange={onSwitch}
          />
        }
        below={
          state.on && (
            <div
              data-web-view-links=""
              style={{ flexBasis: "100%", display: "grid", gap: "var(--space-2)", marginTop: 12 }}
            >
              {state.links.map((link) => (
                <LinkRow key={link} link={link} />
              ))}
              {state.phoneLink ? (
                <PhoneCode link={state.phoneLink} label={m.settingsGeneralWebViewCode()} />
              ) : (
                <div style={{ fontSize: "var(--text-sm)", color: "var(--fg-3)" }}>
                  {m.settingsGeneralWebViewNoTailnet()}
                </div>
              )}
              <div style={{ fontSize: "var(--text-sm)", color: "var(--fg-3)" }}>
                {m.settingsGeneralWebViewLinksNote()}
              </div>
            </div>
          )
        }
      />
      <SettingRow
        id="web-view-reach"
        error={null}
        title={m.settingsGeneralWebViewReach()}
        description={m.settingsGeneralWebViewReachDescription()}
        control={
          <fieldset
            aria-label={m.settingsGeneralWebViewReach()}
            style={{ display: "flex", gap: "var(--space-2)", border: 0, margin: 0, padding: 0 }}
          >
            {WEB_VIEW_REACHES.map((reach) => (
              <Button
                key={reach}
                type="button"
                variant={state.savedReach === reach ? "primary" : "secondary"}
                aria-pressed={state.savedReach === reach}
                data-web-view-reach={reach}
                disabled={saving}
                onClick={() => {
                  if (state.savedReach !== reach) onReach(reach);
                }}
              >
                {reach === "full"
                  ? m.settingsGeneralWebViewReachFull()
                  : m.settingsGeneralWebViewReachWatch()}
              </Button>
            ))}
          </fieldset>
        }
      />
      <SettingRow
        id="web-view-keyless"
        error={error}
        title={m.settingsGeneralWebViewKeyless()}
        description={m.settingsGeneralWebViewKeylessDescription()}
        control={
          <Switch
            aria-label={m.settingsGeneralWebViewKeyless()}
            checked={state.keyless}
            disabled={saving}
            onChange={onKeyless}
          />
        }
      />
    </div>
  );
}
