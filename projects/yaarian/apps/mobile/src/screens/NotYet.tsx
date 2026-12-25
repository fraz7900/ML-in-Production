import { Button, Notice, Screen } from "../ui/kit";
import { PracticeStateLine } from "../ui/PracticePart";
import type { PracticeDoor } from "../viewmodel/practiceAsk";

/** Consent, call settings and quiet hours return with the client state-sync work (T-018); calling with T-015. */
export const FRIEND_CALLS_NOT_YET_TEXT = "Call settings for this friend aren't available yet. Voice calls are coming soon.";
export const CALL_SETTINGS_NOT_YET_TEXT = "Call settings and quiet hours aren't available yet. Voice calls are coming soon.";

/** The Settings tab for now: nothing to change, but signing out stays reachable. */
export function SettingsHome({ onSignOut, practiceOwn = null }: { onSignOut: () => void; practiceOwn?: PracticeDoor["own"] | null }) {
  return (
    <Screen title="Settings">
      <Notice text={CALL_SETTINGS_NOT_YET_TEXT} />
      <PracticeStateLine own={practiceOwn} />
      <Button label="Sign out on this phone" kind="danger" onPress={onSignOut} />
    </Screen>
  );
}
