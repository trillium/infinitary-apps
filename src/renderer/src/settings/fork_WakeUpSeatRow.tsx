import type { ConnectorServiceView, ConnectorTick } from "@shared/connector";
import { ABILITY_WORDS } from "@shared/connectorWords";
import { mayHoldSeat, SEAT_TOOL_ABILITY, seatAbilitiesMissing } from "@shared/fork_wakeUpSeat";
import * as m from "@shared/i18n/messages.generated";

/**
 * The wake-up seat's switch on a connected program's row (docs/connector.md,
 * "The wake-up seat"): on for this session only, so it reads off after every
 * start. A program that cannot hold the seat (`mayHoldSeat`) has its switch
 * disabled, with a line naming the ticks it lacks; a seat that is on can
 * always be switched off.
 */
export function WakeUpSeatRow({
  service,
  onTick,
}: {
  service: ConnectorServiceView;
  onTick: (name: string, tick: ConnectorTick) => void;
}) {
  const on = service.wakeUps === true;
  return (
    <>
      <label className="fm-connector-tick" data-connector-wake-ups="">
        <input
          type="checkbox"
          checked={on}
          disabled={!on && !mayHoldSeat(service)}
          onChange={(event) => onTick(service.name, { wakeUps: event.target.checked })}
        />
        <span>{m.settingsConnectorSeat()}</span>
      </label>
      {seatAbilitiesMissing(service).length > 0 && (
        <p className="fm-integrations-door-note" data-connector-wake-ups-needs="">
          {m.settingsConnectorSeatNeeds({
            service: service.name,
            read: ABILITY_WORDS[SEAT_TOOL_ABILITY.wake_ups](),
            talk: ABILITY_WORDS[SEAT_TOOL_ABILITY.wake_up](),
          })}
        </p>
      )}
      <p className="fm-integrations-door-note" data-connector-wake-ups-note="">
        {m.settingsConnectorSeatNote({ service: service.name })}
      </p>
    </>
  );
}
