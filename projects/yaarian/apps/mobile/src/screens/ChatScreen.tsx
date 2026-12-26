import type { AccountId, ChatMessage, Friendship } from "@yaarian/shared";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";

import type { ApiClient } from "../api/client";
import { ApiError } from "../api/errors";
import type { EventBus } from "../events/bus";
import { messageFor, useLoader } from "../hooks/useLoader";
import { useResync } from "../hooks/useResync";
import { Button, Field, Notice, Row, Screen } from "../ui/kit";
import { SafetyPanel } from "../ui/ReportPanel";
import { SaidError } from "../ui/SaidError";
import { useText } from "../ui/useStyles";
import { CHAT_GONE_REPORT_TEXT } from "../viewmodel/goneTexts";
import type { SafetyOutbox } from "../viewmodel/safetyOutbox";
import { applyChatEvent, isMine, mergeMessages, openerLine, validDraft } from "../viewmodel/chat";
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
  /** Moves on when the history is to be read again. */
  resyncs?: number;
  /** The list of friends was read and this friendship is not in it. */
  unlisted?: boolean;
  /** This chat is over: the friend is not there any more, and no report of it is left to write. */
  onGone?: () => void;
}

export function ChatScreen({ api, me, friendship, bus, onBack, onBlocked, blockPeer, onCall, outbox = null, resyncs = 0, unlisted = false, onGone = onBack }: ChatScreenProps) {
  const history = useLoader(() => api.listMessages(friendship.id).then((list) => list.items), {
    // A live message that arrived before the (slow) history response must survive it.
    merge: (loaded, current) => mergeMessages(loaded, current ?? []),
  });
  const look = useText();
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [reporting, setReporting] = useState<ChatMessage["id"] | null>(null);
  const { set, reload } = history;

  // Gone for good once the list or the history says so (F-T-052-252); a read that fails says nothing.
  const [wasGone, setWasGone] = useState(false);
  const gone = wasGone || unlisted || history.errorCode === "not_found";
  /** Only the report form is left: it was open when the person went, and the server still takes the report. */
  const [reportOnly, setReportOnly] = useState(false);
  const formOpen = useRef(false);
  useResync(resyncs, () => (gone ? undefined : reload()));
  useEffect(() => {
    if (!gone) return;
    setWasGone(true);
    set([]);
    setDraft("");
    setNotice(null);
    // Words of a report that are not sent stay reachable, with the form open or closed (T-052 A7d).
    if (formOpen.current || (outbox?.draft(friendship.friend) ?? "") !== "") setReportOnly(true);
    else onGone();
  }, [gone]);

  useEffect(
    () =>
      gone
        ? undefined
        : bus.subscribe((event) => {
            if (event.type === "chat.message") set((current) => [...applyChatEvent(current ?? [], friendship.id, event.message)]);
          }),
    [bus, friendship.id, set, gone],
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
      if (failure instanceof ApiError && failure.code === "not_found") reload();
    }
  };

  const opener = openerLine(friendship, me);
  return (
    <Screen title={gone ? "Report" : friendship.friendHandle} onBack={gone ? onGone : onBack}>
      {gone ? (
        reportOnly ? <SaidError text={CHAT_GONE_REPORT_TEXT} /> : null
      ) : (
        <>
          <Notice text={FRIEND_CALLS_NOT_YET_TEXT} />
          <Notice text={history.error ?? notice} tone="error" />
          {opener === null ? null : <Text style={look.body}>{opener}</Text>}
          {(history.data ?? []).map((message) => (
            <View key={message.id} style={{ alignSelf: isMine(message, me) ? "flex-end" : "flex-start", maxWidth: "85%", gap: 2 }}>
              <Text style={look.body}>{message.text}</Text>
              {isMine(message, me) ? null : <Button label="Report message" kind="link" onPress={() => setReporting(message.id)} />}
            </View>
          ))}
          <Field label="Message" value={draft} onChangeText={setDraft} multiline autoCapitalize="sentences" />
          <Row>
            <Button label="Send" disabled={text === null} onPress={() => void send()} />
            {onCall === undefined ? null : <Button label="Call" kind="secondary" onPress={onCall} />}
          </Row>
        </>
      )}
      <SafetyPanel
        api={api}
        target={{ accountId: friendship.friend, context: "chat", ...(reporting === null ? {} : { messageId: reporting }) }}
        onBlocked={onBlocked}
        name={gone ? null : friendship.friendHandle}
        onOpenChange={(open) => (formOpen.current = open)}
        outbox={outbox}
        {...(blockPeer === undefined ? {} : { blockPeer })}
      />
    </Screen>
  );
}
