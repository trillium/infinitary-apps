import * as m from "@shared/i18n/messages.generated";
import type { DeviceSignIns } from "@shared/signIns";
import { useCallback, useEffect, useId, useState } from "react";
import { useShellStore } from "../app/store";
import { Button, Input } from "../design";
import { focusWithRing } from "../design/focus";
import { ArrivalWait } from "./AccountGroup";
import { ROW_GAP } from "./settingRows";

/**
 * Add a token in a computer's group of Settings -> Intelligence
 * (docs/claude-client.md, "A folder of setup tokens"): the same guided add as
 * this Mac's own, run on that computer. Its link and paste box are drawn by
 * the group's sign-in step, since the mint is one of that computer's sign-ins
 * (`setup-token-mint-on-work`); the code goes back to it once and the token
 * never leaves it.
 */
/** Scrolls a computer's group into view and puts focus on its sign-in step once that draws, as a card's landing does for an account. */
function landOn(deviceId: string): void {
  const group = document.querySelector<HTMLElement>(
    `[data-device-sign-ins="${CSS.escape(deviceId)}"]`,
  );
  if (!group) return;
  group.scrollIntoView?.({ block: "center" });
  const place = () => {
    const field = group.querySelector<HTMLElement>(
      ".fm-sign-in-step :is(input, textarea, button):not([disabled])",
    );
    if (field) focusWithRing(field);
    return field !== null;
  };
  if (place()) return;
  const watch = new MutationObserver(() => {
    if (place()) watch.disconnect();
  });
  watch.observe(group, { childList: true, subtree: true });
  setTimeout(() => watch.disconnect(), 10_000);
}

export function DeviceTokenAdd({
  device,
  minting,
  who,
}: {
  device: Pick<DeviceSignIns, "deviceId" | "reach" | "setupTokenMint" | "signIns">;
  /** A mint of this computer's is running or has ended and waits for Done: its step is drawn above. */
  minting: boolean;
  /** How the computer is named in words ("Mac mini"). */
  who: string;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const fieldId = useId();
  const pending = useShellStore((s) => s.pendingMintToken);

  const { deviceId } = device;
  const start = useCallback(
    (account: string) => {
      setError(null);
      void window.infinitary.accounts
        .add("claude", "oauth", { deviceId, setupToken: { name: account.trim() } })
        .then(() => setOpen(false))
        .catch((caught: unknown) =>
          setError(caught instanceof Error ? caught.message : String(caught)),
        );
    },
    [deviceId],
  );

  // A sign-in card's Use a setup token lands here with the name its file takes, and starts the mint.
  const ready = device.signIns !== null && device.reach === "in-reach";
  useEffect(() => {
    if (!pending || pending.computer !== deviceId || !ready) return;
    useShellStore.getState().clearPendingMintToken();
    setName(pending.name);
    setOpen(true);
    start(pending.name);
    landOn(deviceId);
  }, [pending, deviceId, ready, start]);

  // A card's request leaves with Settings, so it never starts a mint unasked on a later visit.
  useEffect(
    () => () => {
      if (useShellStore.getState().pendingMintToken?.computer === deviceId)
        useShellStore.getState().clearPendingMintToken();
    },
    [deviceId],
  );

  if (pending?.computer === deviceId && !ready)
    return (
      <ArrivalWait
        reach={device.reach === "connecting" ? "connecting" : "away"}
        who={who}
        onCancel={() => useShellStore.getState().clearPendingMintToken()}
      />
    );
  if (!device.setupTokenMint || device.reach !== "in-reach" || minting) return null;
  return (
    <div
      className="fm-device-token-add"
      data-device-add-token={device.deviceId}
      style={{ marginTop: ROW_GAP }}
    >
      {open ? (
        <form
          className="fm-code-step-actions"
          onSubmit={(event: React.FormEvent) => {
            event.preventDefault();
            if (name.trim()) start(name);
          }}
        >
          <div style={{ flex: 1, minWidth: 220 }}>
            <Input
              id={fieldId}
              mono
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-label={m.settingsDevicesTokenNameLabel()}
              placeholder={m.settingsDevicesTokenNameLabel()}
              autoFocus
            />
          </div>
          <Button variant="primary" size="sm" type="submit" disabled={!name.trim()}>
            {m.settingsDevicesTokenGo()}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setOpen(false);
              requestAnimationFrame(() => {
                const target = document.querySelector<HTMLElement>(
                  `[data-device-add-token="${CSS.escape(deviceId)}"] [data-add-token-button]`,
                );
                if (target) focusWithRing(target);
              });
            }}
          >
            {m.settingsDevicesCancel()}
          </Button>
        </form>
      ) : (
        <Button variant="secondary" size="sm" data-add-token-button onClick={() => setOpen(true)}>
          {m.settingsClaudeTokensAdd()}
        </Button>
      )}
      {error ? (
        <p role="alert" className="fm-code-step-error" data-settings-error="add-token">
          {error}
        </p>
      ) : null}
    </div>
  );
}
