import * as m from "@shared/i18n/messages.generated";
import type { DeviceSignIns } from "@shared/signIns";
import { useCallback, useEffect, useId, useState } from "react";
import { useShellStore } from "../app/store";
import { Button, Input } from "../design";

/**
 * Add a token in a computer's group of Settings -> Intelligence
 * (docs/claude-client.md, "A folder of setup tokens"): the same guided add as
 * this Mac's own, run on that computer. Its link and paste box are drawn by
 * the group's sign-in step, since the mint is one of that computer's sign-ins
 * (`setup-token-mint-on-work`); the code goes back to it once and the token
 * never leaves it.
 */
export function DeviceTokenAdd({
  device,
  minting,
}: {
  device: Pick<DeviceSignIns, "deviceId" | "reach" | "setupTokenMint" | "signIns">;
  /** A mint of this computer's is running or has ended and waits for Done: its step is drawn above. */
  minting: boolean;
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
  const ready = device.signIns !== null;
  useEffect(() => {
    if (!pending || pending.computer !== deviceId || !ready) return;
    useShellStore.getState().clearPendingMintToken();
    setName(pending.name);
    setOpen(true);
    start(pending.name);
  }, [pending, deviceId, ready, start]);

  if (!device.setupTokenMint || device.reach !== "in-reach" || minting) return null;
  return (
    <div className="fm-device-token-add" data-device-add-token={device.deviceId}>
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
          <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
            {m.settingsDevicesCancel()}
          </Button>
        </form>
      ) : (
        <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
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
