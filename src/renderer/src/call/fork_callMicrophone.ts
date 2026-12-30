/** The filters a browser runs on a microphone before anything hears it. */
const UNFILTERED = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

/**
 * The constraints a call's microphone opens with: the app's own, or its
 * filters off for a call through the person's voice service that wants the
 * microphone as it is (docs/fork_voice-service.md). A first mate's computer
 * from before the service answers nothing, and the filters stay on.
 */
export async function callMicrophone(
  constraints: MediaTrackConstraints,
): Promise<MediaTrackConstraints> {
  const service = await window.infinitary?.voiceService?.get().catch(() => undefined);
  return service?.filtered === false ? { ...constraints, ...UNFILTERED } : constraints;
}
