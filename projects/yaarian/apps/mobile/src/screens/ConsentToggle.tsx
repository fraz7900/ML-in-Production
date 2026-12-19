import type { Friendship } from "@yaarian/shared";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { Switch, Text, View } from "react-native";

import type { ApiClient } from "../api/client";
import type { EventBus } from "../events/bus";
import { Notice } from "../ui/kit";
import { ConsentSync } from "../viewmodel/consentSync";

/** Calling itself ships later (T-015); only the private per-friend setting exists in this build. */
export const VOICE_CALLS_SOON_TEXT = "Voice calls are coming soon";
/** Shown while the last answer from the server is unverified (a lost reply, or a live event not yet checked). */
export const CHECKING_TEXT = "Checking with the server…";

/**
 * "Calls with this friend". Shows only MY toggle; disabled until the friendship is warmed up; says
 * "you can both call" only when mutual. The friend's own toggle is never shown or inferred.
 * Changes are serialized and reconciled with the server by `ConsentSync`.
 */
export function ConsentToggle({ api, friendship, bus }: { api: ApiClient; friendship: Friendship; bus: EventBus }) {
  const sync = useMemo(() => new ConsentSync(api, friendship.id), [api, friendship.id]);
  const { view, notice, loadError, checking } = useSyncExternalStore(sync.subscribe, sync.getSnapshot);

  useEffect(() => {
    sync.attach();
    // Subscribe first, then load: an event that beats the first response is newer than that response.
    const unsubscribe = bus.subscribe((event) => {
      if (event.type === "consent.updated") sync.onEvent(event.state);
    });
    void sync.load();
    return () => {
      unsubscribe();
      sync.dispose();
    };
  }, [bus, sync]);

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Switch accessibilityLabel="Calls with this friend" disabled={!view.enabled} value={view.checked} onValueChange={(value) => sync.flip(value)} />
        <Text>Calls with {friendship.friendHandle}</Text>
      </View>
      <Notice text={view.note} />
      <Notice text={checking ? CHECKING_TEXT : null} />
      <Notice text={notice ?? loadError} tone="error" />
      <Notice text={VOICE_CALLS_SOON_TEXT} />
    </View>
  );
}
