import type { AccountId, ChatMessage, Friendship } from "@yaarian/shared";
import { useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";

import type { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import type { EventBus } from "../src/events/bus";
import { messageFor, useLoader } from "../src/hooks/useLoader";
import { useResync } from "../src/hooks/useResync";
import { Button, Field, Notice, Row, Screen, Tile } from "../src/ui/kit";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { SaidError } from "../src/ui/SaidError";
import { elapsed, useTapGuard } from "../src/ui/tapGuard";
import { CoveredContext } from "../src/ui/Underneath";
import { CALL_TAP_GUARD_MS } from "../src/ui/useCallArrival";
import { space, TOUCH_HEIGHT } from "../src/ui/theme";
import { themed, useText } from "../src/ui/useStyles";
import { CHAT_GONE_REPORT_TEXT } from "../src/viewmodel/goneTexts";
import type { SafetyOutbox } from "../src/viewmodel/safetyOutbox";
import { applyChatEvent, isMine, mergeMessages, openerLine, validDraft } from "../src/viewmodel/chat";
import {
  KEEP_FRIEND_LABEL, markRemovalOver, REMOVE_FRIEND_LABEL, removalsOf, removeFriend, removeText, removeTitle, subscribeRemovals,
} from "../src/viewmodel/unfriend";
import { ConfirmScreen } from "../src/screens/ConfirmScreen";
import { FRIEND_CALLS_NOT_YET_TEXT } from "../src/screens/NotYet";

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
  /** Whose memory holds the removals: the sign-in's. */
  removals?: object;
  /** The number of the newest read of the friends. */
  readsAsked?: () => number;
}

export function ChatScreen({ api, me, friendship, bus, onBack, onBlocked, blockPeer, onCall, outbox = null, resyncs = 0, unlisted = false, onGone = onBack, removals = api, readsAsked = () => 0 }: ChatScreenProps) {
  const closed = useRef(false);
  /** The history could not be read. A send or a live message clears the loader's error; only a good read ends this. */
  const [unread, setUnread] = useState<string | null>(null);
  const history = useLoader(() => api.listMessages(friendship.id).then((list) => list.items), {
    // A live message that arrived before the (slow) history response must survive it; nothing writes once gone (F-T-052-402).
    merge: (loaded, current) => {
      setUnread(null);
      return closed.current ? [] : mergeMessages(loaded, current ?? []);
    },
  });
  useEffect(() => {
    if (history.error !== null) setUnread(history.error);
  }, [history.error]);
  const historyLine = history.error ?? unread;
  const look = useText();
  const styles = useStyles();
  const [draft, setDraft] = useState("");
  /** The line of a failed send and the number of the newest send that failed under it: they go together. */
  const [notice, setNotice] = useState<{ text: string; send: number } | null>(null);
  const [reporting, setReporting] = useState<Pick<ChatMessage, "id" | "text"> | null>(null);
  const { set, reload } = history;

  const removal = useSyncExternalStore(
    (heard) => subscribeRemovals(removals, heard),
    () => removalsOf(removals).get(friendship.id),
  );
  const removing = removal?.running === true;
  // Over for good once the list or the history says so (F-T-052-252); a read that fails says nothing.
  const [wasOver, setWasOver] = useState(false);
  const seenOver = wasOver || unlisted || history.errorCode === "not_found";
  // Seen by an earlier screen while my removal ran; a newer list can take that back, so it is not latched here.
  const keptOver = removal?.overAt !== undefined;
  const over = seenOver || keptOver;
  closed.current = over;
  useEffect(() => {
    if (seenOver) setWasOver(true);
  }, [seenOver]);
  useEffect(() => {
    if (seenOver && removing) markRemovalOver(removals, friendship.id, readsAsked());
  }, [seenOver, removing]);
  const wasKept = useRef(keptOver);
  useEffect(() => {
    if (wasKept.current && !keptOver && !seenOver) void reload();
    wasKept.current = keptOver;
  }, [keptOver]);
  /** While my own removal is on its way, its answer says how this chat ends: only the words wait. */
  const gone = over && !removing;
  /** Only the report form is left: it was open when the person went, and the server still takes the report. */
  const [reportOnly, setReportOnly] = useState(false);
  const formOpen = useRef(false);
  useResync(resyncs, () => (over ? undefined : reload({ silent: true })));
  useEffect(() => {
    if (!gone) return;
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
            if (!closed.current && event.type === "chat.message") set((current) => [...applyChatEvent(current ?? [], friendship.id, event.message)]);
          }),
    [bus, friendship.id, set, gone],
  );

  const text = validDraft(draft);
  const sends = useRef(0);
  const send = async () => {
    if (text === null || closed.current) return;
    const draftAtSend = draft;
    const number = ++sends.current;
    try {
      const sent = await api.sendMessage({ friendshipId: friendship.id, text });
      if (closed.current) return;
      set((current) => mergeMessages(current ?? [], [sent]));
      // Clear the box only if the user has not typed something newer while the message was sending.
      setDraft((current) => (current === draftAtSend ? "" : current));
      // Only a send started after the failed one takes its line.
      setNotice((current) => (current !== null && number > current.send ? null : current));
    } catch (failure) {
      if (closed.current) return;
      setNotice((current) => ({ text: messageFor(failure), send: number }));
      if (failure instanceof ApiError && failure.code === "not_found") reload();
    }
  };

  const [asking, setAsking] = useState(false);
  const [blockAsked, setBlockAsked] = useState(false);
  const covered = useContext(CoveredContext);
  const isCovered = covered();
  // A call or the like that comes over the question closes it: nothing was sent.
  useEffect(() => {
    if (isCovered) setAsking(false);
  }, [isCovered]);
  const remove = () => {
    setAsking(false);
    // Asked now: a tap can already be on its way when a call takes over.
    if (covered()) return;
    setNotice(null);
    removeFriend(removals, api, friendship);
  };
  const questionUp = asking && !gone;

  const opener = openerLine(friendship, me);
  const panel = (
    <SafetyPanel
      api={api}
      target={{ accountId: friendship.friend, context: "chat", ...(reporting === null ? {} : { messageId: reporting.id }) }}
      onBlocked={onBlocked}
      name={gone ? null : friendship.friendHandle}
      onOpenChange={(open) => (formOpen.current = open)}
      onBlockQuestionChange={setBlockAsked}
      outbox={outbox}
      openOnly={reporting !== null}
      losesChat={!gone}
      {...(blockPeer === undefined ? {} : { blockPeer })}
    />
  );
  const reportingMessage = reporting !== null;
  const backGuardSince = useRef(Number.NEGATIVE_INFINITY);
  const wasReporting = useRef(reportingMessage);
  if (reportingMessage !== wasReporting.current) {
    backGuardSince.current = elapsed();
    wasReporting.current = reportingMessage;
  }
  const backGuard = useTapGuard(elapsed, backGuardSince, CALL_TAP_GUARD_MS);

  return (
    <View style={styles.root}>
      {gone && reportingMessage ? null : (
        <View
          style={reportingMessage || questionUp ? styles.hidden : styles.root}
          accessibilityElementsHidden={reportingMessage || questionUp}
          importantForAccessibility={reportingMessage || questionUp ? "no-hide-descendants" : "auto"}
        >
          <Screen
            title={gone ? "Report" : friendship.friendHandle}
            onBack={gone ? onGone : () => { if (backGuard()) onBack(); }}
            {...(gone ? {} : { backGuard })}
          >
            {gone ? (
              reportOnly ? <SaidError text={CHAT_GONE_REPORT_TEXT} /> : null
            ) : (
              <>
                <Text style={look.small}>{FRIEND_CALLS_NOT_YET_TEXT}</Text>
                <Notice text={historyLine} tone="error" />
                <Notice text={notice === null || notice.text === historyLine ? null : notice.text} tone="error" />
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
                        <Pressable accessibilityRole="button" onPress={() => setReporting({ id: message.id, text: message.text })} style={styles.reportMessage}>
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
            {reportingMessage ? null : panel}
            {gone || !removal?.failure ? null : <SaidError text={removal.failure} />}
            {gone || reportingMessage || blockAsked ? null : (
              <Row>
                <Button label={REMOVE_FRIEND_LABEL} kind="link" disabled={removing} onPress={() => setAsking(true)} />
              </Row>
            )}
          </Screen>
        </View>
      )}
      {questionUp ? (
        <ConfirmScreen
          title={removeTitle(friendship.friendHandle)}
          text={removeText(friendship.friendHandle)}
          keepLabel={KEEP_FRIEND_LABEL}
          onKeep={() => setAsking(false)}
          goLabel={REMOVE_FRIEND_LABEL}
          onGo={remove}
        />
      ) : null}
      {reportingMessage ? (
        <Screen
          title="Report"
          onBack={gone ? onGone : () => { if (backGuard()) setReporting(null); }}
          {...(gone ? {} : { backGuard })}
          focusTitle
        >
          {gone && reportOnly ? <SaidError text={CHAT_GONE_REPORT_TEXT} /> : null}
          <Text style={look.strong}>About this message:</Text>
          <Tile>
            <Text style={look.body}>{reporting.text}</Text>
          </Tile>
          {panel}
        </Screen>
      ) : null}
    </View>
  );
}

const BUBBLE_RADIUS = 20;
const COMPOSER_MAX_HEIGHT = 120;

const useStyles = themed((c) => ({
  root: { flex: 1 },
  hidden: { display: "none" },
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
