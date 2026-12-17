import type { Friendship } from "@yaarian/shared";
import { useEffect, useMemo, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";

import type { ApiClient } from "./api/client";
import { PATHS } from "./api/endpoints";
import { API_BASE_URL } from "./config";
import { EventBus } from "./events/bus";
import { connectEvents, type SocketStatus } from "./events/eventSocket";
import { eventsUrl } from "./events/serverEvents";
import { useCalls } from "./hooks/useCalls";
import { useLoader, type Loaded } from "./hooks/useLoader";
import { ProfileSetupScreen } from "./screens/ProfileSetupScreen";
import { ChatScreen } from "./screens/ChatScreen";
import { CallOverlay } from "./screens/CallScreens";
import { DiscoveryScreen } from "./screens/DiscoveryScreen";
import { FriendsScreen } from "./screens/FriendsScreen";
import { RequestsScreen } from "./screens/RequestsScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import type { SessionStore, StoredSession } from "./session/sessionStore";
import { Button, Notice, Row, Screen } from "./ui/kit";
import { resyncQuietHours } from "./viewmodel/quietHours";

type Tab = "friends" | "discover" | "requests" | "settings";
const TABS: readonly { key: Tab; label: string }[] = [
  { key: "friends", label: "Friends" },
  { key: "discover", label: "Find friends" },
  { key: "requests", label: "Requests" },
  { key: "settings", label: "Settings" },
];

export interface SignedInAppProps {
  api: ApiClient;
  store: SessionStore;
  session: StoredSession;
  onSignOut: () => void;
}

/** Simple state-based navigation (the pinned dependencies have no navigation library). */
export function SignedInApp({ api, store, session, onSignOut }: SignedInAppProps) {
  const [tab, setTab] = useState<Tab>("friends");
  const [chatWith, setChatWith] = useState<Friendship | null>(null);
  const [socketStatus, setSocketStatus] = useState<SocketStatus>("connecting");
  const bus = useMemo(() => new EventBus(), []);
  const friends = useLoader(() => api.listFriends());
  const catalog = useLoader(() => api.getCatalog());
  const profile = useLoader(() => api.getMyProfile());
  const calls = useCalls(api, session.accountId, bus);
  const { reload: reloadFriends } = friends;

  useEffect(
    () =>
      connectEvents({
        url: eventsUrl(API_BASE_URL, PATHS.events),
        token: session.sessionToken,
        onEvent: (event) => {
          bus.publish(event);
          if (event.type === "block.applied") reloadFriends();
        },
        onStatus: setSocketStatus,
      }),
    [bus, session.sessionToken, reloadFriends],
  );

  useEffect(() => {
    // Time zone or DST changes move the UTC quiet-hours window: re-upload when it no longer matches.
    const resync = async () => {
      try {
        const window = await store.loadQuietWindow();
        if (window === null) return;
        const server = await api.getCallSettings();
        const wanted = resyncQuietHours(window, server.quietHours, new Date().getTimezoneOffset());
        if (wanted !== null) await api.setCallSettings({ receiveCalls: server.receiveCalls, quietHours: wanted });
      } catch {
        // Best effort: the next foreground retries. Nothing is logged.
      }
    };
    void resync();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void resync();
    });
    return () => subscription.remove();
  }, [api, store]);

  const callOverlay = <CallOverlay api={api} me={session.accountId} calls={calls} />;
  if (calls.phase.kind !== "idle") return callOverlay;

  const leaveChat = () => {
    setChatWith(null);
    reloadFriends();
  };

  // A missing profile (404 not_found, always the case right after registration) needs the setup screen.
  if (profile.errorCode === "not_found") {
    return catalog.data === null ? (
      <WaitScreen title="Set up your profile" state={catalog} />
    ) : (
      <ProfileSetupScreen api={api} catalog={catalog.data} onSaved={(saved) => profile.set(saved)} />
    );
  }
  if (profile.data === null) return <WaitScreen title="Yaarian" state={profile} />;

  if (chatWith !== null) {
    return (
      <ChatScreen
        api={api}
        me={session.accountId}
        friendship={chatWith}
        bus={bus}
        onBack={leaveChat}
        onCall={() => calls.start(chatWith.id)}
        onBlocked={leaveChat}
      />
    );
  }

  return (
    <View style={styles.root}>
      <View style={styles.content}>
        {tab === "friends" ? <FriendsScreen friends={friends} onOpen={setChatWith} /> : null}
        {tab === "discover" ? (
          catalog.data === null ? (
            <WaitScreen title="Find friends" state={catalog} />
          ) : (
            <DiscoveryScreen api={api} catalog={catalog.data} own={profile.data} />
          )
        ) : null}
        {tab === "requests" ? <RequestsScreen api={api} me={session.accountId} bus={bus} onFriendsChanged={reloadFriends} /> : null}
        {tab === "settings" ? <SettingsScreen api={api} store={store} onSignOut={onSignOut} /> : null}
      </View>
      <Notice text={calls.error} tone="error" />
      {socketStatus === "update_required" ? <Notice text="Please update Yaarian to keep receiving live updates." tone="error" /> : null}
      <Row>
        {TABS.map((item) => (
          <Button key={item.key} label={item.label} kind={tab === item.key ? "primary" : "secondary"} onPress={() => setTab(item.key)} />
        ))}
      </Row>
    </View>
  );
}

function WaitScreen({ title, state }: { title: string; state: Pick<Loaded<unknown>, "error" | "reload"> }) {
  return (
    <Screen title={title}>
      <Notice text={state.error ?? "Loading…"} tone={state.error === null ? "info" : "error"} />
      {state.error === null ? null : <Button label="Try again" onPress={state.reload} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#fff" },
  content: { flex: 1 },
});
