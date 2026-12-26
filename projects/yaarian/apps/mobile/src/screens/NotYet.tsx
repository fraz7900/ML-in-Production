import { useEffect } from "react";
import { Button, Notice, Screen, Tile } from "../ui/kit";
import { PracticeRequestsSwitch, PracticeStateLine } from "../ui/PracticePart";
import type { PracticeSession } from "../practice/meeting";
import { DELETE_ENTRY } from "../viewmodel/deletionTexts";

/** Consent, call settings and quiet hours return with the client state-sync work (T-018); calling with T-015. */
export const FRIEND_CALLS_NOT_YET_TEXT = "Call settings for this friend aren't available yet. Voice calls are coming soon.";
export const CALL_SETTINGS_NOT_YET_TEXT = "Call settings and quiet hours aren't available yet. Voice calls are coming soon.";

/** The Settings tab for now: edit profile and practice switch; signing out stays reachable. */
export function SettingsHome({ onSignOut, onDelete, onEditProfile, practiceOwn = null }: { onSignOut: () => void; onDelete?: (() => void) | undefined; onEditProfile?: (() => void) | undefined; practiceOwn?: PracticeSession["own"] | null }) {
  // Opened: what another device changed is seen (F-T-041-2659).
  useEffect(() => practiceOwn?.refresh(), [practiceOwn]);
  return (
    <Screen title="Settings">
      <Tile>
        <Notice text={CALL_SETTINGS_NOT_YET_TEXT} />
        {onEditProfile === undefined ? null : <Button label="Edit your profile" kind="secondary" onPress={onEditProfile} />}
        <PracticeStateLine own={practiceOwn} />
        <PracticeRequestsSwitch own={practiceOwn} />
      </Tile>
      <Button label="Sign out on this phone" kind="secondary" onPress={onSignOut} />
      {/* The very bottom (T-052). */}
      {onDelete === undefined ? null : <Button label={DELETE_ENTRY} kind="link" onPress={onDelete} />}
    </Screen>
  );
}
