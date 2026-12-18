import { formatDateTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { LOG_LINK_NAME_MAX, type LogLinkView } from "@shared/logLinks";
import { useEffect, useRef, useState } from "react";
import { copyText } from "../clipboard";
import { Button } from "../design";

/** The contract change a home lists once it keeps log links (`log-links.md`). */
const LOG_LINKS_CHANGE = "log-links";

/** The address a page on another device reaches this computer's web view by: a tailnet address when one listens, else loopback. */
function reachedBy(addresses: readonly string[]): string | null {
  const away = addresses.find((one) => !/^(127\.|localhost|\[::1\])/.test(one));
  return away ?? addresses[0] ?? null;
}

const when = (at: number) => formatDateTime(at, { dateStyle: "medium", timeStyle: "short" });

/**
 * Settings, Integrations, Log links (docs/web-view.md, "The log page"): one
 * row per device that may read the first mate's conversation and host log in
 * a browser, and New log link, which names the device and puts the link on the
 * clipboard at once, so the key is never drawn.
 */
export function LogLinksSection() {
  const [available, setAvailable] = useState(false);
  const [links, setLinks] = useState<readonly LogLinkView[]>([]);
  const [address, setAddress] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    void window.infinitary.app
      .healthcheck()
      .then(async (home) => {
        if (!live || !(home.changes ?? []).includes(LOG_LINKS_CHANGE)) return;
        const view = await window.infinitary.integrations.logLinks();
        const web = await window.infinitary.webView.state().catch(() => null);
        if (!live) return;
        setLinks(view.links);
        setAddress(web?.on ? reachedBy(web.addresses) : null);
        setAvailable(true);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (adding) field.current?.focus();
  }, [adding]);

  if (!available) return null;

  const end = (id: string) =>
    void window.infinitary.integrations
      .changeLogLinks({ end: { id } })
      .then(({ view }) => {
        setLinks(view.links);
        setStatus(null);
      })
      .catch(() => setStatus(m.settingsLogLinksFailed()));

  const make = () => {
    const device = name.trim();
    if (device === "" || address === null) return;
    void window.infinitary.integrations
      .changeLogLinks({ make: { name: device } })
      .then(async ({ view, path }) => {
        setLinks(view.links);
        if (path === null) return setStatus(m.settingsLogLinksFailed());
        await copyText(`http://${address}${path}`);
        setStatus(m.settingsLogLinksCopied());
        setAdding(false);
        setName("");
      })
      .catch(() => setStatus(m.settingsLogLinksFailed()));
  };

  return (
    <div className="fm-forges-box fm-integrations-inbox" data-log-links-section="">
      <div className="fm-integrations-inbox-title">{m.settingsLogLinksTitle()}</div>
      <p className="fm-integrations-door-lead">{m.settingsLogLinksIntro()}</p>
      {links.length === 0 && (
        <p className="fm-integrations-door-note" data-log-links-none="">
          {m.settingsLogLinksNone()}
        </p>
      )}
      {links.map((link) => (
        <div key={link.id} className="fm-integrations-door" data-log-link={link.id}>
          <div className="fm-integrations-door-line">
            <span>{link.name}</span>
            <span className="fm-integrations-door-buttons">
              <Button
                variant="secondary"
                size="sm"
                aria-label={m.settingsLogLinksEndFor({ name: link.name })}
                onClick={() => end(link.id)}
              >
                {m.settingsLogLinksEnd()}
              </Button>
            </span>
          </div>
          <p className="fm-integrations-door-note">
            {m.settingsLogLinksMade({ when: when(link.made) })} ·{" "}
            {link.lastRead === null
              ? m.settingsLogLinksNeverRead()
              : m.settingsLogLinksRead({ when: when(link.lastRead) })}
          </p>
        </div>
      ))}
      {adding ? (
        <form
          className="fm-integrations-door-line"
          onSubmit={(event) => {
            event.preventDefault();
            make();
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              setAdding(false);
            }
          }}
        >
          <label className="fm-connector-tick">
            <span>{m.settingsLogLinksName()}</span>
            <input
              ref={field}
              type="text"
              maxLength={LOG_LINK_NAME_MAX}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <span className="fm-integrations-door-buttons">
            <Button type="submit" variant="secondary" size="sm" disabled={name.trim() === ""}>
              {m.settingsLogLinksMake()}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setAdding(false)}>
              {m.settingsLogLinksCancel()}
            </Button>
          </span>
        </form>
      ) : (
        <div className="fm-integrations-door-line">
          <span />
          <span className="fm-integrations-door-buttons">
            <Button
              variant="secondary"
              size="sm"
              disabled={address === null}
              onClick={() => setAdding(true)}
            >
              {m.settingsLogLinksNew()}
            </Button>
          </span>
        </div>
      )}
      {address === null && (
        <p className="fm-integrations-door-note" data-log-links-web-view-off="">
          {m.settingsLogLinksWebViewOff()}
        </p>
      )}
      {status && (
        <p className="fm-integrations-door-note" role="status">
          {status}
        </p>
      )}
    </div>
  );
}
