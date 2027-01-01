import { join } from "node:path";
import type { PhonePushAnswer, PhonePushRegistration } from "@shared/phonePush";
import { OWN_PUSH_KEY_FOLDER, OwnPush, ownPushBuild } from "./fork_ownPush";
import { type PhoneLetterBox, PairingPushRecords as RelayPushRecords } from "./pairingPushRecords";

/**
 * The phone push records with the fork's own iPhone builds among them
 * (docs/phone-push.md, "The fork's own iPhone builds"). Their registrations
 * are kept in the same files; what differs is that this computer posts to
 * Apple for them, and that Infinitary's relay, which never heard of them,
 * holds no letters for them.
 */
export class PairingPushRecords extends RelayPushRecords {
  readonly own: OwnPush;
  /** The grant Apple refused for each of these phones this run, as the relay's refusals are kept. */
  private readonly refusedOwn = new Map<string, string>();

  constructor(...options: ConstructorParameters<typeof RelayPushRecords>) {
    super(...options);
    const [dir, now, , onProblem] = options;
    this.own = new OwnPush(join(dir, OWN_PUSH_KEY_FOLDER), now, onProblem);
  }

  override set(deviceId: string, registration: PhonePushRegistration | null): PhonePushAnswer {
    if (registration && this.refusedOwn.get(deviceId) === registration.grant)
      return { kept: false };
    return super.set(deviceId, registration);
  }

  override letterBoxes(entries: readonly { id: string }[]): PhoneLetterBox[] {
    const own = new Set(
      super
        .targets(entries)
        .filter(({ registration }) => ownPushBuild(registration.grant))
        .map(({ deviceId }) => deviceId),
    );
    return super.letterBoxes(entries).filter(({ deviceId }) => !own.has(deviceId));
  }

  /** Apple takes the address no more: nothing is kept for a letter, since none comes. */
  override forget(deviceId: string, grant: string): void {
    if (!ownPushBuild(grant)) {
      super.forget(deviceId, grant);
      return;
    }
    const [kept] = super.targets([{ id: deviceId }]);
    if (kept?.registration.grant !== grant) return;
    this.refusedOwn.set(deviceId, grant);
    super.set(deviceId, null);
  }
}
