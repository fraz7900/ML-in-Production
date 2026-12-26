import type { AccountId, FriendRequestAction } from "@yaarian/shared";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";

import type { ApiClient } from "../api/client";
import type { ReadableFriendRequest } from "../api/endpoints";
import { messageFor, useLoader } from "../hooks/useLoader";
import type { EventBus } from "../events/bus";
import { useHandles } from "../hooks/useHandles";
import { useResync } from "../hooks/useResync";
import type { SessionScope } from "../sync/sessionScope";
import { Button, Notice, PersonCircle, Row, Screen, Tile } from "../ui/kit";
import { space } from "../ui/theme";
import { themed, useText } from "../ui/useStyles";
import { isQuestionPrompt } from "../viewmodel/discovery";
import { createLatestOnly } from "../viewmodel/latestOnly";
import { applyRequestEvent, inboxRows, mergeRequests, type RequestAction, type RequestRow } from "../viewmodel/requests";

const ACTION_LABEL: Record<RequestAction, string> = { accept: "Accept", decline: "Decline", cancel: "Cancel request" };

export interface RequestsScreenProps {
  api: ApiClient;
  me: AccountId;
  bus: EventBus;
  onFriendsChanged: () => void;
  /** Called after accepting a question request, so the app may open the new chat. */
  onAcceptedQuestion?: (request: ReadableFriendRequest) => void;
  /** Owns the session's handle book; without one, requests show a generic name. */
  scope: SessionScope | undefined;
  /** Moves on when the requests are to be read again. */
  resyncs?: number;
}

export function RequestsScreen({ api, me, bus, onFriendsChanged, onAcceptedQuestion, scope, resyncs = 0 }: RequestsScreenProps) {
  const look = useText();
  const styles = useStyles();
  const inbox = useLoader(() => api.listFriendRequests().then((list) => list.items), { merge: mergeRequests });
  const [notice, setNotice] = useState<string | null>(null);
  const acting = useRef(new Set<string>());
  const { set } = inbox;

  // Read again, the server's list counts: what was held and is not in it goes; what changed meanwhile stays.
  const rereads = useRef(createLatestOnly());
  useResync(resyncs, () => {
    const held = new Set(inbox.data ?? []);
    const mine = rereads.current.begin();
    void api.listFriendRequests().then(
      ({ items }) => {
        if (rereads.current.isCurrent(mine)) set((current) => [...mergeRequests(items, (current ?? []).filter((request) => !held.has(request)))]);
      },
      () => undefined, // a read that fails removes nothing
    );
  });

  useEffect(
    () =>
      bus.subscribe((event) => {
        if (event.type === "friend.request.received" || event.type === "friend.request.updated") {
          set((current) => [...applyRequestEvent(current ?? [], event.request, me)]);
        }
      }),
    [bus, me, set, onFriendsChanged],
  );

  const act = async (row: RequestRow, action: RequestAction) => {
    if (acting.current.has(row.id)) return;
    acting.current.add(row.id);
    const input: FriendRequestAction = { requestId: row.id, action };
    try {
      const updated = await api.actOnFriendRequest(input);
      set((current) => [...applyRequestEvent(current ?? [], updated, me)]);
      if (updated.status === "accepted") {
        onFriendsChanged();
        if (action === "accept" && isQuestionPrompt(updated.introPromptId)) onAcceptedQuestion?.(updated);
      }
      setNotice(null);
    } catch (failure) {
      setNotice(messageFor(failure));
    } finally {
      acting.current.delete(row.id);
    }
  };

  const rows = inboxRows(inbox.data ?? [], me);
  const handleOf = useHandles(scope, [...rows.incoming, ...rows.outgoing].map((row) => row.counterpart));
  const renderRows = (list: RequestRow[]) =>
    list.map((row) => {
      const handle = handleOf(row.counterpart);
      const sent = row.direction === "outgoing";
      const question = row.isQuestion;
      return (
        <Tile key={row.id}>
          <View style={styles.head}>
            <PersonCircle name={handle} />
            <Text accessibilityLabel={sent ? `To ${handle}` : `From ${handle}`} style={[sent ? look.body : look.strong, styles.name]}>
              {sent ? `To ${handle}` : handle}
            </Text>
          </View>
          <Text style={question ? look.heading : sent ? look.small : look.body}>{row.introText}</Text>
          <Row>
            {row.actions.map((action) => (
              <Button key={action} label={ACTION_LABEL[action]} kind={action === "accept" ? "primary" : "secondary"} onPress={() => void act(row, action)} />
            ))}
          </Row>
        </Tile>
      );
    });

  return (
    <Screen title="Requests">
      <Notice text={inbox.error ?? notice} tone="error" />
      <Text style={look.strong}>Received</Text>
      {inbox.data === null ? null : rows.incoming.length === 0 ? <Notice text="No requests waiting." /> : renderRows(rows.incoming)}
      <Text style={look.strong}>Sent</Text>
      {inbox.data === null ? null : rows.outgoing.length === 0 ? <Notice text="No pending requests." /> : renderRows(rows.outgoing)}
    </Screen>
  );
}

const useStyles = themed(() => ({
  head: { flexDirection: "row", alignItems: "center", gap: space.medium },
  name: { flex: 1 },
}));
