import { type SavedTokenRef, savedSetupTokenRefs } from "./fork_savedSetupTokenFirst";

/**
 * Fork: move a saved Claude sign-in between the home and its paired computers,
 * on a connected program's ask (docs/helper/fork_admin-controls.md). The home
 * reads a setup token one computer already keeps and places it on another, on
 * the orders a saved token is already tried with. The value is held only for
 * that one hop and is never returned, recorded or logged.
 */

export type MoveComputer = { id: string | null; names: string[] };

export type MoveRow = {
  id: string;
  enabled: boolean;
  identity?: string;
  label?: string;
  organization?: string;
  tokenLogin?: string;
};

export type MoveSignInDeps = {
  computers: () => MoveComputer[];
  accounts: (computer: string | null) => MoveRow[];
  canTry: (computer: string | null) => boolean;
  read: (ref: SavedTokenRef) => Promise<string | undefined>;
  place: (accountKey: string, token: string) => Promise<"placed" | "refused">;
  keyOn: (computer: string | null, accountId: string) => string;
};

export type MoveSignInAnswer = { moved: true } | { moved: false; why: string };
export type MoveSignIn = (login: string, to: string) => Promise<MoveSignInAnswer>;

const same = (a: string | undefined, b: string) => a?.trim().toLowerCase() === b;

export function moveSignInOn(deps: MoveSignInDeps): MoveSignIn {
  return async (login, to) => {
    const wanted = login.trim().toLowerCase();
    const named = to.trim().toLowerCase();
    const computers = deps.computers();
    const targets = computers.filter((one) => one.names.some((name) => same(name, named)));
    const [target] = targets;
    if (!target || targets.length > 1)
      return {
        moved: false,
        // i18n-exempt: answered to the connected program, never shown to a person
        why: `Name one paired computer: ${computers.map((one) => one.names[0]).join(", ")}.`,
      };
    const row = deps
      .accounts(target.id)
      .find((one) => same(one.identity, wanted) || same(one.label, wanted));
    // i18n-exempt: answered to the connected program, never shown to a person
    if (!row) return { moved: false, why: `That computer lists no Claude account ${login}.` };
    if (!deps.canTry(target.id))
      // i18n-exempt: answered to the connected program, never shown to a person
      return { moved: false, why: "That computer is out of reach or takes no setup token." };
    const refs = savedSetupTokenRefs(
      { identity: row.identity, label: row.label, organization: row.organization },
      computers
        .filter((one) => one.id !== target.id)
        .map((one) => ({ computer: one.id, accounts: deps.accounts(one.id) })),
    );
    if (refs.length === 0)
      return {
        moved: false,
        // i18n-exempt: answered to the connected program, never shown to a person
        why: "No other computer keeps a setup token for that login. Only a setup token moves; a browser sign-in stays where it was made.",
      };
    for (const ref of refs) {
      const token = await deps.read(ref).catch(() => undefined);
      if (!token) continue;
      const placed = await deps
        .place(deps.keyOn(target.id, row.id), token)
        .catch(() => "refused" as const);
      if (placed === "placed") return { moved: true };
    }
    return {
      moved: false,
      // i18n-exempt: answered to the connected program, never shown to a person
      why: "The sign-in was refused there: the token did not join that account, or a token file of that name is already there.",
    };
  };
}
