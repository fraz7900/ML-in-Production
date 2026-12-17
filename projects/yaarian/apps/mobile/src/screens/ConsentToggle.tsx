import type { Friendship } from "@yaarian/shared";
import { useEffect, useState } from "react";
import { Switch, Text, View } from "react-native";

import { ApiError } from "../api/errors";
import type { ApiClient } from "../api/client";
import type { EventBus } from "../events/bus";
import { messageFor, useLoader } from "../hooks/useLoader";
import { Button, Notice } from "../ui/kit";
import { consentToggleView, optimisticConsent } from "../viewmodel/consent";
import { errorText } from "../viewmodel/errorText";

/**
 * "Calls with this friend". Shows only MY toggle; disabled until the friendship is warmed up; says
 * "you can both call" only when mutual. The friend's own toggle is never shown or inferred.
 */
export function ConsentToggle({ api, friendship, bus, onCall }: { api: ApiClient; friendship: Friendship; bus: EventBus; onCall: () => void }) {
  const consent = useLoader(() => api.getCallConsent(friendship.id));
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
    if (consent.data === null) return;
    set(optimisticConsent(consent.data, enabled));
    try {
      set(await api.setCallConsent({ friendshipId: friendship.id, enabled }));
      setNotice(null);
    } catch (failure) {
      consent.reload();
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
      {view.canCall ? <Button label="Call" onPress={onCall} /> : null}
    </View>
  );
}
