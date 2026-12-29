import { useEffect } from "react";
import { useShellStore } from "../app/store";
import { anonMask, onAnonChange, setAnonOn, setAnonRules } from "./anonState";
import { startWindowAnon } from "./anonWindow";

async function settled<T>(read: (() => Promise<T>) | undefined, none: T): Promise<T> {
  try {
    return read ? await read() : none;
  } catch {
    return none;
  }
}

/**
 * Reads the names anon mode hides from the window's own reads, again on each
 * push that can change them: a quota reading (which also follows an account
 * added or renamed), a project host's sign-in, an integration and a computer.
 */
function followSources(): () => void {
  const api = window.infinitary;
  let stopped = false;
  let reading = 0;
  const read = async () => {
    const turn = ++reading;
    const [quota, accounts, signIns, forges, integrations, devices] = await Promise.all([
      settled(api.quota?.snapshot, null),
      settled(api.accounts?.list, []),
      settled(api.devices?.signIns, []),
      settled(api.forges?.list, null),
      settled(api.integrations?.list, null),
      settled(api.devices?.list, []),
    ]);
    if (stopped || turn !== reading) return;
    const there = signIns.flatMap((device) => (device.signIns ? [device.signIns] : []));
    setAnonRules({
      signInNames: quota?.panelSignInNames ?? [],
      accounts: [...accounts, ...there.flatMap((device) => device.accounts)],
      quotaRows: [
        ...(quota?.providers ?? []),
        ...there.flatMap((device) => device.quota?.providers ?? []),
      ],
      forgeLogins: [
        ...(forges?.signIns ?? []).map((signIn) => signIn.login),
        ...there.flatMap((device) => device.forges?.signIns ?? []).map((signIn) => signIn.login),
      ],
      commitIdentities: [
        ...(forges?.signIns ?? []),
        ...there.flatMap((device) => device.forges?.signIns ?? []),
      ].flatMap((signIn) =>
        signIn.commitIdentity && typeof signIn.commitIdentity === "object"
          ? [signIn.commitIdentity]
          : [],
      ),
      integrationAccounts: (integrations?.integrations ?? []).map((each) => each.account),
      computers: [...devices, ...signIns],
    });
  };
  void read();
  const again = () => void read();
  const stops = [
    api.quota?.onSnapshot?.(again),
    api.forges?.onChange?.(again),
    api.integrations?.onChange?.(again),
    api.devices?.onDevices?.(again),
    api.devices?.onSignIns?.(again),
  ];
  return () => {
    stopped = true;
    for (const stop of stops) if (typeof stop === "function") stop();
  };
}

/**
 * Keeps this window in anon mode while Settings, Appearance has it on: the
 * names it hides are read, and the window's words masked, only then.
 */
export function useAnonMode(): void {
  const anonMode = useShellStore((s) => s.anonMode);
  useEffect(() => {
    if (!anonMode) {
      setAnonOn(false);
      return;
    }
    // On before the window's first pass, which masks with what `anonMask` answers.
    setAnonOn(true);
    const stopSources = followSources();
    const stopWindow = startWindowAnon(document, anonMask, onAnonChange);
    return () => {
      setAnonOn(false);
      stopWindow();
      stopSources();
    };
  }, [anonMode]);
}
