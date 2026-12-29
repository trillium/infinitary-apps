import type { IDE } from "../../../lib-common/index";

export function getActiveSelections(ide: IDE) {
  return (
    ide.activeTextEditor?.selections.map((selection) => ({
      selection,
      editor: ide.activeTextEditor!,
    })) ?? []
  );
}
