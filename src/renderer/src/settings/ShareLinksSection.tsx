import { formatDateTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import {
  SHARE_LINKS_SETTINGS_ITEM,
  type ShareDepth,
  type ShareLinksView,
  type ShareLinkView,
} from "@shared/shareLinks";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useShellStore } from "../app/store";
import { Button, focusWithRing } from "../design";
import { isView } from "../devices/viewWords";
import "./forges.css";
import "./integrations.css";

/**
 * Links you shared (docs/share-links.md): Settings → General → Sharing's
 * list of the read-only links the captain made on the app's share card,
 * newest first, each with whom it is for, what it shows, when it ends, how
 * often it was opened, Copy link and Remove. A link's key never reaches
 * this list; Copy link asks for the address only when pressed. Create
 * link lands here (`settingsItem` "share-links") with the newest link's
 * Copy link focused. A computer controlling another draws no Copy link:
 * the address answers only on the first mate's computer, which alone
 * hands it out, so the list says to copy it there.
 */

const DEPTH_WORDS: Record<ShareDepth, () => string> = {
  titles: () => m.shareCardDepthTitles(),
  card: () => m.shareCardDepthCard(),
  thread: () => m.shareCardDepthThread(),
};

function scopeWords(link: ShareLinkView): string {
  if (link.scope.kind === "project") {
    return m.settingsShareLinksProject({ name: link.scope.name || link.scope.key });
  }
  return m.settingsShareLinksCards({ count: link.scope.cards.length });
}

function endWords(link: ShareLinkView): string {
  if (link.endsAt === null) return m.shareCardLastsUntilRemoved();
  return link.ended
    ? m.settingsShareLinksEnded({ when: formatDateTime(link.endsAt) })
    : m.settingsShareLinksEnds({ when: formatDateTime(link.endsAt) });
}

function openWords(link: ShareLinkView): string {
  if (link.lastOpenedAt === null) return m.settingsShareLinksNeverOpened();
  return m.settingsShareLinksOpened({
    count: link.opens,
    when: formatDateTime(link.lastOpenedAt),
  });
}

export function ShareLinksSectionView({
  view,
  busy,
  copied,
  error,
  arrived,
  copyOn = null,
  onCopy,
  onRemove,
}: {
  view: ShareLinksView | null;
  /** The link whose Remove is on its way. */
  busy: string | null;
  /** The link whose Copy link just copied, or failed to. */
  copied: { id: string; outcome: "copied" | "failed" } | null;
  error: string | null;
  /** Bumped when Create link lands here, to bring the newest link into view. */
  arrived?: number;
  /** The first mate's computer, on a computer that controls it: links are copied there. */
  copyOn?: string | null;
  onCopy: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const ids = useId();
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!arrived || !box.current) return;
    const newest = box.current.querySelector<HTMLElement>("[data-share-link-copy]");
    (newest ?? box.current).scrollIntoView?.({ block: "nearest" });
    if (newest) focusWithRing(newest);
    else box.current.focus({ preventScroll: true });
  }, [arrived]);
  if (!view) return null;
  return (
    <section
      ref={box}
      tabIndex={-1}
      aria-labelledby={`${ids}-title`}
      className="fm-forges-box fm-share-links"
      data-share-links=""
    >
      <div className="fm-private-sites-head">
        <div id={`${ids}-title`} className="fm-integrations-inbox-title">
          {m.settingsShareLinksTitle()}
        </div>
        <p className="fm-integrations-door-lead">{m.settingsShareLinksLead()}</p>
        {copyOn !== null && view.links.length > 0 && (
          <p className="fm-integrations-door-lead" data-share-links-copy-there="">
            {m.settingsShareLinksCopyThere({ computer: copyOn })}
          </p>
        )}
      </div>
      {view.links.length === 0 ? (
        <p className="fm-private-sites-empty" data-share-links-empty="">
          {m.settingsShareLinksEmpty()}
        </p>
      ) : (
        <ul className="fm-private-sites-list" aria-label={m.settingsShareLinksTitle()}>
          {view.links.map((link) => {
            const outcome = copied?.id === link.id ? copied.outcome : null;
            return (
              <li
                key={link.id}
                className="fm-share-links-row"
                data-share-link={link.id}
                data-share-link-ended={link.ended ? "" : undefined}
              >
                <div className="fm-share-links-text">
                  <span className="fm-share-links-who">
                    {m.settingsShareLinksFor({ name: link.forWhom })}
                  </span>
                  <span className="fm-share-links-what">
                    {scopeWords(link)} · {DEPTH_WORDS[link.depth]()}
                  </span>
                  <span className="fm-share-links-meta" data-share-link-meta="">
                    {endWords(link)} · {openWords(link)}
                  </span>
                </div>
                <div className="fm-share-links-actions">
                  {!link.ended && copyOn === null && (
                    <Button
                      variant="secondary"
                      size="sm"
                      aria-label={m.settingsShareLinksCopyLabel({ name: link.forWhom })}
                      data-share-link-copy=""
                      onClick={() => onCopy(link.id)}
                    >
                      {outcome === "copied"
                        ? m.settingsShareLinksCopied()
                        : m.settingsShareLinksCopy()}
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label={m.settingsShareLinksRemoveLabel({ name: link.forWhom })}
                    data-share-link-remove=""
                    pending={busy === link.id}
                    onClick={() => onRemove(link.id)}
                  >
                    {m.settingsShareLinksRemove()}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {error && (
        <p role="status" className="fm-share-links-error" data-share-links-error="">
          {error}
        </p>
      )}
    </section>
  );
}

export function ShareLinksSection() {
  const arriving = useShellStore(
    (s) =>
      s.settingsItem?.section === "general" && s.settingsItem.item === SHARE_LINKS_SETTINGS_ITEM,
  );
  const [view, setView] = useState<ShareLinksView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState<{ id: string; outcome: "copied" | "failed" } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [arrived, setArrived] = useState(0);
  const thisMac = useShellStore((s) => s.thisMac);
  const load = useCallback(async () => {
    setView(await window.infinitary.shares.list().catch(() => null));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  // Create link on the share card: the list reads the new link, then takes the keyboard.
  useEffect(() => {
    if (!arriving) return;
    useShellStore.getState().clearSettingsItem();
    void load().then(() => setArrived((count) => count + 1));
  }, [arriving, load]);
  useEffect(() => {
    if (copied?.outcome !== "copied") return;
    const reset = setTimeout(() => setCopied(null), 1500);
    return () => clearTimeout(reset);
  }, [copied]);
  const copy = async (id: string) => {
    setError(null);
    try {
      const address = await window.infinitary.shares.link(id);
      await navigator.clipboard.writeText(address);
      setCopied({ id, outcome: "copied" });
      void load();
    } catch {
      // The address is refused once the link was removed elsewhere or the
      // listener cannot start: say so in the window's words and show the list
      // as it now stands, never Electron's English invoke error.
      setCopied({ id, outcome: "failed" });
      setError(m.settingsShareLinksCouldNotCopy());
      void load();
    }
  };
  const remove = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      setView(await window.infinitary.shares.remove(id));
    } catch {
      setError(m.settingsShareLinksCouldNotRemove());
    } finally {
      setBusy(null);
    }
  };
  return (
    <ShareLinksSectionView
      view={view}
      busy={busy}
      copied={copied}
      error={error}
      arrived={arrived}
      copyOn={isView(thisMac) ? thisMac.name : null}
      onCopy={(id) => void copy(id)}
      onRemove={(id) => void remove(id)}
    />
  );
}
