import type { AccountId, ChatMessage, Friendship } from "@yaarian/shared";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import type { ApiClient } from "../api/client";
import type { EventBus } from "../events/bus";
import { messageFor, useLoader } from "../hooks/useLoader";
import { Button, Field, Notice, Row, Screen } from "../ui/kit";
import { SafetyPanel } from "../ui/ReportPanel";
import type { SafetyOutbox } from "../viewmodel/safetyOutbox";
import { applyChatEvent, isMine, mergeMessages, validDraft } from "../viewmodel/chat";
import { FRIEND_CALLS_NOT_YET_TEXT } from "./NotYet";

export interface ChatScreenProps {
  api: ApiClient;
  me: AccountId;
  friendship: Friendship;
  bus: EventBus;
  onBack: () => void;
  onBlocked: () => void;
  /** The call controller's Block, so Block on a chat with a live call stops that call first. */
  blockPeer?: (accountId: AccountId) => Promise<"ok" | "failed">;
  /** Present only while the Call button is offered (rollout switch). */
  onCall?: () => void;
  outbox?: SafetyOutbox | null;
}

export function ChatScreen({ api, me, friendship, bus, onBack, onBlocked, blockPeer, onCall, outbox = null }: ChatScreenProps) {
  const history = useLoader(() => api.listMessages(friendship.id).then((list) => list.items), {
    // A live message that arrived before the (slow) history response must survive it.
    merge: (loaded, current) => mergeMessages(loaded, current ?? []),
  });
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [reporting, setReporting] = useState<ChatMessage | null>(null);
  const { set } = history;

  useEffect(
    () =>
      bus.subscribe((event) => {
        if (event.type === "chat.message") set((current) => [...applyChatEvent(current ?? [], friendship.id, event.message)]);
      }),
    [bus, friendship.id, set],
  );

  const text = validDraft(draft);
  const send = async () => {
    if (text === null) return;
    const draftAtSend = draft;
    try {
      const sent = await api.sendMessage({ friendshipId: friendship.id, text });
      set((current) => mergeMessages(current ?? [], [sent]));
      // Clear the box only if the user has not typed something newer while the message was sending.
      setDraft((current) => (current === draftAtSend ? "" : current));
      setNotice(null);
    } catch (failure) {
      setNotice(messageFor(failure));
    }
  };

  return (
    <Screen
      title={friendship.friendHandle}
      onBack={() => {
        outbox?.read("chat"); // leaving by one's own hand: what this screen said has been had
        onBack();
      }}
    >
      <Notice text={FRIEND_CALLS_NOT_YET_TEXT} />
      <Notice text={history.error ?? notice} tone="error" />
      {(history.data ?? []).map((message) => (
        <View key={message.id} style={{ alignSelf: isMine(message, me) ? "flex-end" : "flex-start", maxWidth: "85%", gap: 2 }}>
          <Text>{message.text}</Text>
          {isMine(message, me) ? null : <Button label="Report message" kind="link" onPress={() => setReporting(message)} />}
        </View>
      ))}
      <Field label="Message" value={draft} onChangeText={setDraft} multiline autoCapitalize="sentences" />
      <Row>
        <Button label="Send" disabled={text === null} onPress={() => void send()} />
        {onCall === undefined ? null : <Button label="Call" kind="secondary" onPress={onCall} />}
      </Row>
      <SafetyPanel
        api={api}
        target={{ accountId: friendship.friend, context: "chat", ...(reporting === null ? {} : { messageId: reporting.id }) }}
        onBlocked={onBlocked}
        name={friendship.friendHandle}
        outbox={outbox}
        {...(blockPeer === undefined ? {} : { blockPeer })}
      />
    </Screen>
  );
}
