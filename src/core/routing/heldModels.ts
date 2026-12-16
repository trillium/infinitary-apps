import type { AccountView } from "@shared/accounts";
import type { AccountVault } from "../pi/accountVault";
import { allowanceRowProviderOf } from "../quota/catalog";
import type { RankedModel } from "./placedWork";

/**
 * The models held spent on every account of a provider no allowance is read
 * for (`AccountView.modelHolds`), as catalog rows at no room until the first
 * hold resets: no reading would ever show them spent, so routing would pick
 * the refused model again. A read provider's reading already says it.
 */
export function heldModelRows(
  accounts: readonly Pick<AccountView, "providerId" | "modelHolds">[],
  nowMs: number,
): RankedModel[] {
  return accounts.flatMap((account, index) => {
    const { providerId } = account;
    if (allowanceRowProviderOf(providerId) !== undefined) return [];
    // Each provider is answered once, at its first account.
    if (accounts.findIndex((other) => other.providerId === providerId) !== index) return [];
    const siblings = accounts.filter((other) => other.providerId === providerId);
    return (account.modelHolds ?? []).flatMap(({ model }) => {
      const resets = siblings.map(
        (sibling) =>
          sibling.modelHolds?.find((hold) => hold.model === model && hold.resetsAt > nowMs)
            ?.resetsAt,
      );
      if (!resets.every((at) => at !== undefined)) return [];
      return [
        {
          provider: providerId,
          id: model,
          label: model,
          effectivePercentRemaining: 0,
          resetsAtMs: Math.min(...resets),
        },
      ];
    });
  });
}

/** `heldModelRows` over this Mac's own enabled accounts. */
export function vaultHeldModels(vault: AccountVault, nowMs: number): RankedModel[] {
  return heldModelRows(
    vault
      .list()
      .filter((account) => account.enabled)
      .map(({ id, providerId }) => ({ providerId, modelHolds: vault.modelHolds.standing(id) })),
    nowMs,
  );
}
