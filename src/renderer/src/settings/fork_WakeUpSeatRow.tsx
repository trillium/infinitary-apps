import type { ConnectorServiceView, ConnectorTick } from "@shared/connector";
import * as m from "@shared/i18n/messages.generated";

/**
 * The wake-up seat's switch on a connected program's row (docs/connector.md,
 * "The wake-up seat"): on for this session only, so it reads off after every
 * start. A paused program cannot hold the seat, so its switch is disabled.
 */
export function WakeUpSeatRow({
  service,
  onTick,
}: {
  service: ConnectorServiceView;
  onTick: (name: string, tick: ConnectorTick) => void;
}) {
  return (
    <>
      <label className="fm-connector-tick" data-connector-wake-ups="">
        <input
          type="checkbox"
          checked={service.wakeUps === true}
          disabled={service.paused}
          onChange={(event) => onTick(service.name, { wakeUps: event.target.checked })}
        />
        <span>{m.settingsConnectorSeat()}</span>
      </label>
      <p className="fm-integrations-door-note" data-connector-wake-ups-note="">
        {m.settingsConnectorSeatNote({ service: service.name })}
      </p>
    </>
  );
}
