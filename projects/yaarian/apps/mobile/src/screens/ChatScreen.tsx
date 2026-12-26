import type { AccountId, ChatMessage, Friendship } from "@yaarian/shared";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";

import type { ApiClient } from "../api/client";
import { ApiError } from "../api/errors";
import type { EventBus } from "../events/bus";
import { messageFor, useLoader } from "../hooks/useLoader";
import { useResync } from "../hooks/useResync";
import { Button, Field, Notice, Row, Screen, Tile } from "../ui/kit";
import { SafetyPanel } from "../ui/ReportPanel";
import { SaidError } from "../ui/SaidError";
import { space, TOUCH_HEIGHT } from "../ui/theme";
import { themed, useText } from "../ui/useStyles";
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
  const styles = useStyles();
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
          {opener === null ? null : (
            <View style={styles.opener}>
              <Tile>
                <Text style={[look.small, styles.openerText]}>{opener}</Text>
              </Tile>
            </View>
          )}
          {(history.data ?? []).map((message) => {
            const mine = isMine(message, me);
            return (
              <View key={message.id} style={[styles.bubbleWrap, mine ? styles.mineWrap : styles.otherWrap]}>
                <View style={[styles.bubble, mine ? styles.mineBubble : styles.otherBubble]}>
                  <Text style={[look.body, mine && styles.mineText]}>{message.text}</Text>
                </View>
                {mine ? null : (
                  <Pressable accessibilityRole="button" onPress={() => setReporting(message.id)} style={styles.reportMessage}>
                    <Text style={look.small}>Report message</Text>
                  </Pressable>
                )}
              </View>
            );
          })}
          <View style={styles.composer}>
            <View style={styles.inputWrap}>
              <Field label="Message" value={draft} onChangeText={setDraft} multiline autoCapitalize="sentences" style={styles.input} />
            </View>
            <Button label="Send" disabled={text === null} onPress={() => void send()} />
          </View>
          {onCall === undefined ? null : (
            <Row>
              <Button label="Call" kind="secondary" onPress={onCall} />
            </Row>
          )}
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

const BUBBLE_RADIUS = 20;
const COMPOSER_MAX_HEIGHT = 120;

const useStyles = themed((c) => ({
  opener: { alignSelf: "center", maxWidth: "90%" },
  openerText: { textAlign: "center" },
  bubbleWrap: { maxWidth: "85%" },
  mineWrap: { alignSelf: "flex-end" },
  otherWrap: { alignSelf: "flex-start" },
  bubble: { borderRadius: BUBBLE_RADIUS, paddingVertical: space.small, paddingHorizontal: space.medium },
  mineBubble: { backgroundColor: c.action },
  otherBubble: { backgroundColor: c.tile },
  mineText: { color: c.onAction },
  reportMessage: { minHeight: TOUCH_HEIGHT, justifyContent: "center", alignSelf: "flex-start", paddingRight: space.medium },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: space.small },
  inputWrap: { flex: 1 },
  input: { maxHeight: COMPOSER_MAX_HEIGHT },
}));
