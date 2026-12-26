import type { Friendship } from "@yaarian/shared";
import { useEffect, useSyncExternalStore } from "react";
import { Switch, Text, View } from "react-native";

import type { SessionScope } from "../sync/sessionScope";
import { Notice } from "../ui/kit";
import { useText } from "../ui/useStyles";
import { consentSyncFor, type ConsentSyncSnapshot } from "../viewmodel/consentSync";

/** Calling itself ships later (T-015); only the private per-friend setting exists in this build. */
export const VOICE_CALLS_SOON_TEXT = "Voice calls are coming soon";
/** Shown while the last answer from the server is unverified (a lost reply, or a live event not yet checked). */
export const CHECKING_TEXT = "Checking with the server…";

/** What a screen reads when the scope no longer hands out objects (draining or closed): nothing. */
const NO_SYNC = { subscribe: () => () => undefined, getSnapshot: (): ConsentSyncSnapshot | null => null };

/**
 * "Calls with this friend". Shows only MY toggle; disabled until the friendship is warmed up; says
 * "you can both call" only when mutual. The friend's own toggle is never shown or inferred.
 * The synced object belongs to the session scope (one per friendship): this screen only attaches to it, so leaving
 * the screen never cancels a pending change and a second mount never creates a second queue (F-T-023-154).
 */
export function ConsentToggle({ scope, friendship }: { scope: SessionScope; friendship: Friendship }) {
  const look = useText();
  const sync = consentSyncFor(scope, friendship.id);
  const snapshot = useSyncExternalStore(sync?.subscribe ?? NO_SYNC.subscribe, sync?.getSnapshot ?? NO_SYNC.getSnapshot);

  useEffect(() => {
    if (sync === null) return undefined;
    sync.attach();
    void sync.load(); // the scope's object already listens to the bus, so no event can beat this first load unseen
    return () => sync.dispose();
  }, [sync]);

  if (sync === null || snapshot === null) return null;
  const { view, notice, loadError, checking } = snapshot;
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Switch accessibilityLabel="Calls with this friend" disabled={!view.enabled} value={view.checked} onValueChange={(value) => sync.flip(value)} />
        <Text style={[look.body, { flexShrink: 1 }]}>Calls with {friendship.friendHandle}</Text>
      </View>
      <Notice text={view.note} />
      <Notice text={checking ? CHECKING_TEXT : null} />
      <Notice text={notice ?? loadError} tone="error" />
      <Notice text={VOICE_CALLS_SOON_TEXT} />
    </View>
  );
}
