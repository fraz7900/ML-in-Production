import type { AccountId, ChatMessage, Friendship } from "@yaarian/shared";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import type { ApiClient } from "../api/client";
import type { EventBus } from "../events/bus";
import { messageFor, useLoader } from "../hooks/useLoader";
import { Button, Field, Notice, Row, Screen } from "../ui/kit";
import { SafetyPanel } from "../ui/ReportPanel";
import { applyChatEvent, isMine, mergeMessages, validDraft } from "../viewmodel/chat";
import { ConsentToggle } from "./ConsentToggle";

export interface ChatScreenProps {
  api: ApiClient;
  me: AccountId;
  friendship: Friendship;
  bus: EventBus;
  onBack: () => void;
  onCall: () => void;
  onBlocked: () => void;
  /** The last call error (e.g. a refused call start), shown here because the user is in the chat. */
  callError: string | null;
}

export function ChatScreen({ api, me, friendship, bus, onBack, onCall, onBlocked, callError }: ChatScreenProps) {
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
    try {
      const sent = await api.sendMessage({ friendshipId: friendship.id, text });
      set((current) => mergeMessages(current ?? [], [sent]));
      setDraft("");
      setNotice(null);
    } catch (failure) {
      setNotice(messageFor(failure));
    }
  };

  return (
    <Screen title={friendship.friendHandle} onBack={onBack}>
      <ConsentToggle api={api} friendship={friendship} bus={bus} onCall={onCall} />
      <Notice text={history.error ?? notice ?? callError} tone="error" />
      {(history.data ?? []).map((message) => (
        <View key={message.id} style={{ alignSelf: isMine(message, me) ? "flex-end" : "flex-start", maxWidth: "85%", gap: 2 }}>
          <Text>{message.text}</Text>
          {isMine(message, me) ? null : <Button label="Report message" kind="link" onPress={() => setReporting(message)} />}
        </View>
      ))}
      <Field label="Message" value={draft} onChangeText={setDraft} multiline autoCapitalize="sentences" />
      <Row>
        <Button label="Send" disabled={text === null} onPress={() => void send()} />
      </Row>
      <SafetyPanel
        api={api}
        target={{ accountId: friendship.friend, context: "chat", ...(reporting === null ? {} : { messageId: reporting.id }) }}
        onBlocked={onBlocked}
      />
    </Screen>
  );
}
