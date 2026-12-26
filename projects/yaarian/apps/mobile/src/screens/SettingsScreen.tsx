import { useEffect, useRef, useState } from "react";
import { Switch, Text, View } from "react-native";

import type { CallSettingsWriter } from "../session/callSettingsWriter";
import type { ApiClient } from "../api/client";
import type { QuietHoursSync } from "../session/quietHoursSync";
import { messageFor, useLoader } from "../hooks/useLoader";
import { Button, Field, Notice, Screen } from "../ui/kit";
import { useText } from "../ui/useStyles";
import { formatClock, parseClock, toLocalWindow, toUtcQuietHours, type LocalQuietWindow } from "../viewmodel/quietHours";

const DEFAULT_START = "22:00";
const DEFAULT_END = "07:00";

function localOffsetMinutes(): number {
  return new Date().getTimezoneOffset();
}

/** Global receive-calls switch and quiet hours (entered in local time, uploaded as UTC minutes). */
export function SettingsScreen({
  api,
  writer,
  quietSync,
  onSignOut,
}: {
  api: ApiClient;
  writer: CallSettingsWriter;
  quietSync: QuietHoursSync;
  onSignOut: () => void;
}) {
  const look = useText();
  const settings = useLoader(() => api.getCallSettings());
  const [start, setStart] = useState<string | null>(null);
  const [end, setEnd] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const current = settings.data;
  // The screen is unmounted when the session ends: a write confirmed after that must not touch storage.
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  const localQuiet = current?.quietHours == null ? null : toLocalWindow(current.quietHours, localOffsetMinutes());
  const startText = start ?? (localQuiet === null ? DEFAULT_START : formatClock(localQuiet.startLocalMinute));
  const endText = end ?? (localQuiet === null ? DEFAULT_END : formatClock(localQuiet.endLocalMinute));

  /** Receive-calls: only that field is sent; the writer fills the rest from the server's CURRENT state. */
  const saveReceiveCalls = async (receiveCalls: boolean): Promise<void> => {
    try {
      const confirmed = await writer.update(() => ({ receiveCalls }));
      if (!active.current) return;
      settings.set(confirmed);
      setNotice("Saved.");
    } catch (failure) {
      if (active.current) setNotice(messageFor(failure));
    }
  };

  /** Quiet hours: the server write and remembering the local window are ONE queued step (`QuietHoursSync`). */
  const saveQuietWindow = async (window: LocalQuietWindow | null): Promise<void> => {
    try {
      const { settings: confirmed, remembered } = await quietSync.saveLocalWindow(window);
      if (!active.current) return;
      settings.set(confirmed);
      setNotice(remembered || window === null ? "Saved." : "Saved, but this phone couldn't remember it for time-zone changes.");
    } catch (failure) {
      if (active.current) setNotice(messageFor(failure));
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
    void saveQuietWindow(window);
  };

  return (
    <Screen title="Call settings">
      <Notice text={settings.error ?? notice} tone={settings.error === null ? "info" : "error"} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Switch
          accessibilityLabel="Receive calls"
          disabled={current === null}
          value={current?.receiveCalls ?? false}
          onValueChange={(value) => void saveReceiveCalls(value)}
        />
        <Text style={[look.body, { flexShrink: 1 }]}>Receive calls from friends</Text>
      </View>
      <Text style={look.strong}>Quiet hours (your local time)</Text>
      <Field label="From" value={startText} onChangeText={setStart} />
      <Field label="Until" value={endText} onChangeText={setEnd} />
      <Button label="Save quiet hours" disabled={current === null} onPress={saveQuietHours} />
      <Button label="Turn quiet hours off" kind="secondary" disabled={current?.quietHours == null} onPress={() => void saveQuietWindow(null)}
      />
      <Button label="Sign out on this phone" kind="danger" onPress={onSignOut} />
    </Screen>
  );
}
