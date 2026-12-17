/**
 * Output-routing rules (pure, so they are unit-tested without native modules).
 *
 * LiveKit's AudioSession exposes only what we SELECT, not the live route: iOS offers just `default` and
 * `force_speaker`; Android offers `speaker`, `earpiece`, `headset`, `bluetooth` when present. So the app's
 * "speaker" state means "the last selectAudioOutput that succeeded", never a read-back of the hardware.
 */

export type Os = "ios" | "android" | (string & {});

const ANDROID_EXTERNAL_PREFERENCE = ["bluetooth", "headset", "earpiece"] as const;

/**
 * The output id to select, or null when nothing suitable is available. Speaker off goes back to the
 * system default on iOS (which already prefers a connected headset) and to bluetooth, then headset, then
 * earpiece on Android, so a connected headset is respected.
 */
export function outputFor(os: Os, wantSpeaker: boolean, available: readonly string[]): string | null {
  if (os === "ios") {
    const id = wantSpeaker ? "force_speaker" : "default";
    return available.includes(id) ? id : null;
  }
  if (wantSpeaker) return available.includes("speaker") ? "speaker" : null;
  return ANDROID_EXTERNAL_PREFERENCE.find((id) => available.includes(id)) ?? null;
}

/**
 * Earpiece-first policy applied before joining (see AudioSession.configureAudio): headsets win over the
 * earpiece, the earpiece wins over the speaker. iOS `defaultOutput: earpiece` never overrides a headset
 * because the iOS default route already prefers one.
 */
export const EARPIECE_FIRST_ANDROID_ORDER = ["bluetooth", "headset", "earpiece", "speaker"] as const;
