import type { Friendship } from "@yaarian/shared";
import { useEffect, useState } from "react";
import { Switch, Text, View } from "react-native";

import { ApiError } from "../api/errors";
import type { ApiClient } from "../api/client";
import type { EventBus } from "../events/bus";
import { messageFor, useLoader } from "../hooks/useLoader";
import { Notice } from "../ui/kit";
import { consentToggleView, optimisticConsent } from "../viewmodel/consent";
import { errorText } from "../viewmodel/errorText";

/** Calling itself ships later (T-015); only the private per-friend setting exists in this build. */
export const VOICE_CALLS_SOON_TEXT = "Voice calls are coming soon";

/**
 * "Calls with this friend". Shows only MY toggle; disabled until the friendship is warmed up; says
 * "you can both call" only when mutual. The friend's own toggle is never shown or inferred.
 */
export function ConsentToggle({ api, friendship, bus }: { api: ApiClient; friendship: Friendship; bus: EventBus }) {
  // A live consent.updated that arrived before the first response is newer than that response.
  const consent = useLoader(() => api.getCallConsent(friendship.id), { merge: (loaded, current) => current ?? loaded });
  const [notice, setNotice] = useState<string | null>(null);
  const { set } = consent;

  useEffect(
    () =>
      bus.subscribe((event) => {
        if (event.type === "consent.updated" && event.state.friendshipId === friendship.id) set(event.state);
      }),
    [bus, friendship.id, set],
  );

  const view = consentToggleView(consent.data);

  const change = async (enabled: boolean) => {
    const previous = consent.data;
    if (previous === null) return;
    set(optimisticConsent(previous, enabled));
    try {
      set(await api.setCallConsent({ friendshipId: friendship.id, enabled }));
      setNotice(null);
    } catch (failure) {
      set(previous);
      setNotice(failure instanceof ApiError ? errorText(failure.code) : messageFor(failure));
    }
  };

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Switch accessibilityLabel="Calls with this friend" disabled={!view.enabled} value={view.checked} onValueChange={(value) => void change(value)} />
        <Text>Calls with {friendship.friendHandle}</Text>
      </View>
      <Notice text={view.note} />
      <Notice text={notice ?? consent.error} tone="error" />
      <Notice text={VOICE_CALLS_SOON_TEXT} />
    </View>
  );
}
