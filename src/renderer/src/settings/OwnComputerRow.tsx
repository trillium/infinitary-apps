import type { OwnComputerNames } from "@shared/devices";
import * as m from "@shared/i18n/messages.generated";
import type { ComputerDirected } from "@shared/placement";
import { RowMenu } from "../design";
import { RenameQuestion, THIS_ROW } from "./DeviceRename";
import { DirectedLine } from "./DirectedLine";
import { awakeWords } from "./ownComputerNames";

/**
 * This computer's own row on Your devices (docs/devices.md, "A name the
 * person chooses"): where the first mate lives, its chosen and own names,
 * what the standing directions said of it and whether it stays awake, with
 * Rename once its names are read; renaming, the row is its rename question.
 */
export function OwnComputerRow({
  renaming,
  names,
  home,
  detail,
  directions,
  onRename,
  onClose,
}: {
  renaming: boolean;
  names: OwnComputerNames | null;
  home: string;
  /** The line under its name, as `thisFacts` words it for the window showing the tab. */
  detail: string;
  directions: readonly ComputerDirected[] | undefined;
  onRename: () => void;
  onClose: (saved: boolean) => void;
}) {
  if (renaming && names)
    return (
      <RenameQuestion
        row={THIS_ROW}
        ownName={names.name}
        shown={names.chosen ?? names.name}
        onClose={onClose}
      />
    );
  return (
    <div className="fm-devices-row" data-device-row={THIS_ROW}>
      <span className="fm-devices-dot" data-tone="ok" />
      <span className="fm-devices-text">
        <span className="fm-devices-name">{home}</span>
        <span className="fm-devices-detail">{detail}</span>
        <DirectedLine directions={directions} computerId={null} />
        {names?.awake && (
          <span className="fm-devices-summary" data-device-awake="" title={names.awake.direction}>
            {awakeWords(names.awake)}
          </span>
        )}
      </span>
      {names && (
        <RowMenu
          className="fm-devices-more"
          label={m.settingsDevicesRowActions({ device: home })}
          items={[{ id: "rename", label: m.settingsDevicesRename(), onSelect: onRename }]}
        />
      )}
    </div>
  );
}
