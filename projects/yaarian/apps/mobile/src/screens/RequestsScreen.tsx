import type { AccountId, FriendRequestAction } from "@yaarian/shared";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import type { ApiClient } from "../api/client";
import { messageFor, useLoader } from "../hooks/useLoader";
import type { EventBus } from "../events/bus";
import { useHandles } from "../hooks/useHandles";
import type { SessionScope } from "../sync/sessionScope";
import { Button, Notice, Row, Screen } from "../ui/kit";
import { applyRequestEvent, inboxRows, mergeRequests, type RequestAction, type RequestRow } from "../viewmodel/requests";

const ACTION_LABEL: Record<RequestAction, string> = { accept: "Accept", decline: "Decline", cancel: "Cancel request" };

export interface RequestsScreenProps {
  api: ApiClient;
  me: AccountId;
  bus: EventBus;
  onFriendsChanged: () => void;
  /** Owns the session's handle book; without one, requests show a generic name. */
  scope: SessionScope | undefined;
}

export function RequestsScreen({ api, me, bus, onFriendsChanged, scope }: RequestsScreenProps) {
  const inbox = useLoader(() => api.listFriendRequests().then((list) => list.items), { merge: mergeRequests });
  const [notice, setNotice] = useState<string | null>(null);
  const { set } = inbox;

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
    const input: FriendRequestAction = { requestId: row.id, action };
    try {
      const updated = await api.actOnFriendRequest(input);
      set((current) => [...applyRequestEvent(current ?? [], updated, me)]);
      if (updated.status === "accepted") onFriendsChanged();
      setNotice(null);
    } catch (failure) {
      setNotice(messageFor(failure));
    }
  };

  const rows = inboxRows(inbox.data ?? [], me);
  const handleOf = useHandles(scope, [...rows.incoming, ...rows.outgoing].map((row) => row.counterpart));
  const renderRows = (list: RequestRow[]) =>
    list.map((row) => (
      <View key={row.id} style={{ gap: 6 }}>
        <Text style={{ fontWeight: "600" }}>{row.direction === "incoming" ? `From ${handleOf(row.counterpart)}` : `To ${handleOf(row.counterpart)}`}</Text>
        <Text>{row.introText}</Text>
        <Row>
          {row.actions.map((action) => (
            <Button key={action} label={ACTION_LABEL[action]} kind={action === "accept" ? "primary" : "secondary"} onPress={() => void act(row, action)} />
          ))}
        </Row>
      </View>
    ));

  return (
    <Screen title="Requests">
      <Notice text={inbox.error ?? notice} tone="error" />
      <Text style={{ fontWeight: "600" }}>Received</Text>
      {rows.incoming.length === 0 ? <Notice text="No requests waiting." /> : renderRows(rows.incoming)}
      <Text style={{ fontWeight: "600" }}>Sent</Text>
      {rows.outgoing.length === 0 ? <Notice text="No pending requests." /> : renderRows(rows.outgoing)}
    </Screen>
  );
}
