import type { AccountId, CallSettings, QuietHours } from "@yaarian/shared";
import { useState } from "react";
import { Switch, Text, View } from "react-native";

import type { ApiClient } from "../api/client";
import type { SessionStore } from "../session/sessionStore";
import { messageFor, useLoader } from "../hooks/useLoader";
import { Button, Field, Notice, Screen } from "../ui/kit";
import { formatClock, parseClock, toLocalWindow, toUtcQuietHours, type LocalQuietWindow } from "../viewmodel/quietHours";

const DEFAULT_START = "22:00";
const DEFAULT_END = "07:00";

function localOffsetMinutes(): number {
  return new Date().getTimezoneOffset();
}

/** Global receive-calls switch and quiet hours (entered in local time, uploaded as UTC minutes). */
export function SettingsScreen({ api, store, accountId, onSignOut }: { api: ApiClient; store: SessionStore; accountId: AccountId; onSignOut: () => void }) {
  const settings = useLoader(() => api.getCallSettings());
  const [start, setStart] = useState<string | null>(null);
  const [end, setEnd] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const current = settings.data;

  const localQuiet = current?.quietHours == null ? null : toLocalWindow(current.quietHours, localOffsetMinutes());
  const startText = start ?? (localQuiet === null ? DEFAULT_START : formatClock(localQuiet.startLocalMinute));
  const endText = end ?? (localQuiet === null ? DEFAULT_END : formatClock(localQuiet.endLocalMinute));

  /** Saves to the server; resolves to what the SERVER confirmed, or null when it refused. */
  const save = async (receiveCalls: boolean, quietHours: QuietHours | null): Promise<CallSettings | null> => {
    try {
      const confirmed = await api.setCallSettings({ receiveCalls, quietHours });
      settings.set(confirmed);
      setNotice("Saved.");
      return confirmed;
    } catch (failure) {
      setNotice(messageFor(failure));
      return null;
    }
  };

  /** The local window is remembered only AFTER the server confirmed it, bound to this account and that value. */
  const saveAndRemember = async (receiveCalls: boolean, quietHours: QuietHours | null, window: LocalQuietWindow | null) => {
    const confirmed = await save(receiveCalls, quietHours);
    if (confirmed === null) return;
    try {
      await store.saveQuietWindow(
        window === null || confirmed.quietHours === null ? null : { accountId, ...window, confirmedUtc: confirmed.quietHours },
      );
    } catch {
      setNotice("Saved, but this phone couldn't remember it for time-zone changes.");
    }
  };

  const saveQuietHours = () => {
    const startMinute = parseClock(startText);
    const endMinute = parseClock(endText);
    const window =
      startMinute === null || endMinute === null ? null : { startLocalMinute: startMinute, endLocalMinute: endMinute };
    const quietHours = window === null ? null : toUtcQuietHours(window, localOffsetMinutes());
    if (window === null || quietHours === null) {
      setNotice("Enter two different times as HH:MM, for example 22:00 and 07:00.");
      return;
    }
    void saveAndRemember(current?.receiveCalls ?? true, quietHours, window);
  };

  return (
    <Screen title="Call settings">
      <Notice text={settings.error ?? notice} tone={settings.error === null ? "info" : "error"} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Switch
          accessibilityLabel="Receive calls"
          disabled={current === null}
          value={current?.receiveCalls ?? false}
          onValueChange={(value) => void save(value, current?.quietHours ?? null)}
        />
        <Text>Receive calls from friends</Text>
      </View>
      <Text style={{ fontWeight: "600" }}>Quiet hours (your local time)</Text>
      <Field label="From" value={startText} onChangeText={setStart} />
      <Field label="Until" value={endText} onChangeText={setEnd} />
      <Button label="Save quiet hours" disabled={current === null} onPress={saveQuietHours} />
      <Button label="Turn quiet hours off" kind="secondary" disabled={current?.quietHours == null} onPress={() => void saveAndRemember(current?.receiveCalls ?? true, null, null)}
      />
      <Button label="Sign out on this phone" kind="danger" onPress={onSignOut} />
    </Screen>
  );
}
