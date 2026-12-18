import type { Friendship } from "@yaarian/shared";
import { useEffect, useMemo, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";

import type { ApiClient } from "./api/client";
import { PATHS } from "./api/endpoints";
import { EventBus } from "./events/bus";
import { connectEvents, type SocketStatus } from "./events/eventSocket";
import { eventsUrl } from "./events/serverEvents";
import { useLoader, type Loaded } from "./hooks/useLoader";
import { ChatScreen } from "./screens/ChatScreen";
import { DiscoveryScreen } from "./screens/DiscoveryScreen";
import { FriendsScreen } from "./screens/FriendsScreen";
import { ProfileSetupScreen } from "./screens/ProfileSetupScreen";
import { RequestsScreen } from "./screens/RequestsScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import type { SessionStore, StoredSession } from "./session/sessionStore";
import { Button, Notice, Row, Screen } from "./ui/kit";
import { CallSettingsWriter } from "./session/callSettingsWriter";
import { QuietHoursSync } from "./session/quietHoursSync";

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
  /** The validated `ws(s)://` backend origin (derived from the validated https origin in production). */
  wsOrigin: string;
  onSignOut: () => void;
  /** A storage problem to show (e.g. the session could not be saved on this phone). */
  notice?: string | null;
}

function WaitScreen({ title, state, onSignOut }: { title: string; state: Pick<Loaded<unknown>, "error" | "reload">; onSignOut: () => void }) {
  return (
    <Screen title={title}>
      <Notice text={state.error ?? "Loading…"} tone={state.error === null ? "info" : "error"} />
      {state.error === null ? null : <Button label="Try again" onPress={state.reload} />}
      <Button label="Sign out on this phone" kind="danger" onPress={onSignOut} />
    </Screen>
  );
}

/** Simple state-based navigation (the pinned dependencies have no navigation library). */
export function SignedInApp({ api: rootApi, store, session, wsOrigin, onSignOut, notice = null }: SignedInAppProps) {
  // Everything this session starts is pinned to ITS token: work still running after a sign-out and a new
  // registration can only ever reach the old (now invalid) account, never the new one.
  const api = useMemo(() => rootApi.forSession(session.sessionToken), [rootApi, session.sessionToken]);
  const settingsWriter = useMemo(() => new CallSettingsWriter(api), [api]);
  const quietSync = useMemo(
    () => new QuietHoursSync({ session, store, writer: settingsWriter, offsetMinutes: () => new Date().getTimezoneOffset() }),
    [session, store, settingsWriter],
  );
  const [tab, setTab] = useState<Tab>("friends");
  const [chatWith, setChatWith] = useState<Friendship | null>(null);
  const [socketStatus, setSocketStatus] = useState<SocketStatus>("connecting");
  const bus = useMemo(() => new EventBus(), []);
  const friends = useLoader(() => api.listFriends());
  const catalog = useLoader(() => api.getCatalog());
  const profile = useLoader(() => api.getMyProfile());
  const { reload: reloadFriends } = friends;

  useEffect(
    () =>
      connectEvents({
        url: eventsUrl(wsOrigin, PATHS.events),
        token: session.sessionToken,
        onEvent: (event) => {
          bus.publish(event);
          // Friendship changes are handled here, not by whichever screen happens to be mounted.
          const accepted = event.type === "friend.request.updated" && event.request.status === "accepted";
          if (accepted || event.type === "block.applied") reloadFriends();
        },
        onStatus: setSocketStatus,
      }),
    [bus, session.sessionToken, wsOrigin, reloadFriends],
  );

  useEffect(() => {
    // Time zone or DST changes move the UTC quiet-hours window: repair it when the app is foregrounded.
    // Triggers are coalesced and run in one queue with the user's own quiet-hours saves.
    quietSync.attach();
    const resync = async () => {
      try {
        await quietSync.resync();
      } catch {
        // Best effort: the next foreground retries. Nothing is logged.
      }
    };
    void resync();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void resync();
    });
    return () => {
      // A session change must not cause any later write.
      quietSync.detach();
      subscription.remove();
    };
  }, [quietSync]);

  const leaveChat = () => {
    setChatWith(null);
    reloadFriends();
  };

  // A missing profile (404 not_found, always the case right after registration) needs the setup screen.
  if (profile.errorCode === "not_found") {
    return catalog.data === null ? (
      <WaitScreen title="Set up your profile" state={catalog} onSignOut={onSignOut} />
    ) : (
      <ProfileSetupScreen api={api} catalog={catalog.data} onSaved={(saved) => profile.set(saved)} onSignOut={onSignOut} />
    );
  }
  if (profile.data === null) return <WaitScreen title="Yaarian" state={profile} onSignOut={onSignOut} />;

  if (chatWith !== null) {
    return (
      <ChatScreen
        api={api}
        me={session.accountId}
        friendship={chatWith}
        bus={bus}
        onBack={leaveChat}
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
            <WaitScreen title="Find friends" state={catalog} onSignOut={onSignOut} />
          ) : (
            <DiscoveryScreen api={api} catalog={catalog.data} own={profile.data} />
          )
        ) : null}
        {tab === "requests" ? <RequestsScreen api={api} me={session.accountId} bus={bus} onFriendsChanged={reloadFriends} /> : null}
        {tab === "settings" ? <SettingsScreen api={api} writer={settingsWriter} quietSync={quietSync} onSignOut={onSignOut} /> : null}
      </View>
      <Notice text={notice} tone="error" />
      {socketStatus === "update_required" ? <Notice text="Please update Yaarian to keep receiving live updates." tone="error" /> : null}
      <Row>
        {TABS.map((item) => (
          <Button key={item.key} label={item.label} kind={tab === item.key ? "primary" : "secondary"} onPress={() => setTab(item.key)} />
        ))}
      </Row>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#fff" },
  content: { flex: 1 },
});
