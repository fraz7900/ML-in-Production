import type { AccountId, Friendship, ProfileCard } from "@yaarian/shared";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Text, View } from "react-native";

import type { ApiClient } from "../api/client";
import { ApiError } from "../api/errors";
import { CALL_START_ENABLED } from "../calls/rollout";
import { messageFor } from "../hooks/useLoader";
import { useResync } from "../hooks/useResync";
import { Button, Chip, Notice, PersonCircle, Row, Screen } from "../ui/kit";
import { commonLines, interestName, languageName } from "../viewmodel/displayNames";
import { PracticePart } from "../ui/PracticePart";
import { SafetyPanel } from "../ui/ReportPanel";
import { SaidError } from "../ui/SaidError";
import { elapsed, useTapGuard } from "../ui/tapGuard";
import { radius, space } from "../ui/theme";
import { CALL_TAP_GUARD_MS } from "../ui/useCallArrival";
import { themed, useText } from "../ui/useStyles";
import { PROFILE_GONE_REPORT_TEXT } from "../viewmodel/goneTexts";
import type { PracticeDoor } from "../viewmodel/practiceAsk";
import type { SafetyOutbox } from "../viewmodel/safetyOutbox";
import { helloChoices, questionChoices, type IntroChoice } from "../viewmodel/discovery";
import { DISCOVERY_LABELS } from "../viewmodel/labels";
import { createLatestOnly } from "../viewmodel/latestOnly";
import {
  canForgetAsked,
  canForgetFriend,
  confirmedAsked,
  finishSendingAsked,
  forgetAsked,
  forgetFriend,
  isConflictAsked,
  isKnownFriend,
  nextAskedReadSeq,
  rememberAsked,
  rememberConflict,
  rememberFriend,
  startSendingAsked,
  subscribeAsked,
  wasAsked,
} from "../viewmodel/askedRequests";
import { removalsOf, subscribeRemovals } from "../viewmodel/unfriend";
import type { SessionScope } from "../sync/sessionScope";

export interface ProfileScreenProps {
  api: ApiClient;
  profile: ProfileCard;
  /** The signed-in user's own languages and interests (null when unknown). */
  own: Pick<ProfileCard, "languages" | "interests"> | null;
  onBack: () => void;
  blockPeer?: (accountId: AccountId) => Promise<"ok" | "failed">;
  scope?: SessionScope | undefined;
  outbox?: SafetyOutbox | null;
  /** Practice calls; null while their screens are switched off. */
  practice?: PracticeDoor | null;
  /** Moves on when the profile is to be read again. */
  resyncs?: number;
  /** This person is not there any more, and no report of them is left to write. */
  onGone?: (accountId: AccountId) => void;
  /** Called after Block succeeds (defaults to `onBack`). */
  onBlocked?: () => void;
  /** Monotonic clock for double-tap guards. */
  now?: () => number;
  /** The session's friends. Without them, an accepted request counts as a friendship. */
  friends?: SessionFriends;
}

/** The friends without those I removed. `asked` is the number of the newest read, `answered` of the newest one answered. */
export interface SessionFriends {
  items: readonly Friendship[] | undefined;
  /** The server's list was cut off, so a person can be a friend without being in it. */
  full: boolean;
  asked: () => number;
  answered: number;
  reload: () => void;
}

const SENT_REQUEST_TEXT = "You've sent a request. You'll be friends when they accept.";
const ASKED_YOU_TEXT = "They've already asked you. Answer under Requests.";
const CONFLICT_NEUTRAL_TEXT = "You're already connected, or a request is open. Look under Requests and Chats.";
const FRIENDSHIP_NOTICE = Symbol("friendship notice");
type Requests = Awaited<ReturnType<ApiClient["listFriendRequests"]>>["items"];

export function ProfileScreen({ api, scope, profile, own, onBack, blockPeer, outbox = null, practice = null, resyncs = 0, onGone = onBack, onBlocked = onBack, now = elapsed, friends }: ProfileScreenProps) {
  const look = useText();
  const styles = useStyles();
  const choices = helloChoices(own, CALL_START_ENABLED);
  const questions = questionChoices();
  const [current, setCurrent] = useState<ProfileCard>(profile);
  const [choiceKey, setChoiceKey] = useState<string | null>(() => choices[0]?.key ?? null);
  const [choosingHello, setChoosingHello] = useState(false);
  const [asking, setAsking] = useState(false);
  const [questionKey, setQuestionKey] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const askedKey = scope ?? api;
  const generation = scope?.generation;
  const signInIsCurrent = () => scope === undefined || (scope.state === "open" && scope.generation === generation);
  const askedNow = useSyncExternalStore(
    (onStoreChange) => subscribeAsked(askedKey, onStoreChange),
    () => wasAsked(askedKey, profile.accountId),
  );
  const knownFriend = useSyncExternalStore(
    (onStoreChange) => subscribeAsked(askedKey, onStoreChange),
    () => isKnownFriend(askedKey, profile.accountId),
  );
  const refusedAsked = useSyncExternalStore(
    (onStoreChange) => subscribeAsked(askedKey, onStoreChange),
    () => isConflictAsked(askedKey, profile.accountId),
  );
  const [listBlocked, setListBlocked] = useState(false);
  const listBlockedRef = useRef(false);
  const updateListBlocked = (next: boolean) => {
    listBlockedRef.current = next;
    setListBlocked(next);
  };
  // An accepted request stays listed after a removal, so only the list of friends says who is one now.
  const friendsRef = useRef(friends);
  friendsRef.current = friends;
  /** The newest accepted request, and the number of the newest read of the friends when it was first seen: only a later one can deny it. */
  const acceptedSeen = useRef<{ id: string; at: number } | null>(null);
  /** The requests of the last good read, to work the screen out again from after a removal. */
  const lastRead = useRef<{ items: Requests; readSeq: number } | null>(null);
  /** The number of the newest read of the requests that held an accepted one, or 0. */
  const [acceptedRead, setAcceptedRead] = useState(0);
  const accepted = acceptedRead > 0;
  const listed = friends?.items?.some((friend) => friend.friend === profile.accountId) === true;
  const complete = accepted && friends?.items !== undefined && !friends.full && friends.answered > (acceptedSeen.current?.at ?? 0);
  const isFriend = listed || (accepted && !complete);
  const notFriend = complete && !listed;
  const friendly = isFriend || (knownFriend && !notFriend);
  useEffect(() => {
    if (!signInIsCurrent()) return;
    // Stamped with the read that saw it: a newer read of another profile may still clear it.
    if (isFriend) rememberFriend(askedKey, profile.accountId, acceptedRead);
    else if (notFriend) forgetFriend(askedKey, profile.accountId);
  }, [isFriend, notFriend, acceptedRead]);
  const sent = !sending && (askedNow || friendly || listBlocked);
  const sendLock = useRef(false);
  const pressOffer = useRef<string | null>(null);
  const sendExposedAt = useRef(Number.NEGATIVE_INFINITY);
  const wasAsking = useRef(asking);
  if (wasAsking.current && !asking) sendExposedAt.current = now();
  wasAsking.current = asking;
  const sendGuard = useTapGuard(now, sendExposedAt, CALL_TAP_GUARD_MS);
  const [notice, setNotice] = useState<string | typeof FRIENDSHIP_NOTICE | null>(null);
  const noticeText = notice === FRIENDSHIP_NOTICE ? (friendly ? CONFLICT_NEUTRAL_TEXT : null) : notice;
  const choice = choices.find((item) => item.key === choiceKey) ?? choices[0] ?? null;
  const question = questions.find((item) => item.key === questionKey) ?? null;
  const active = asking ? question : choice;
  const sendKey = asking ? `q:${question?.key ?? "none"}` : `h:${choice?.key ?? "none"}`;

  /** Only the report form is left (F-T-052-252): the profile is gone, and the server still takes the report. */
  const [reportOnly, setReportOnly] = useState(false);
  const formOpen = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const reads = useRef(createLatestOnly());
  const outgoingReads = useRef(createLatestOnly());
  const applyConflictFromList = (items: readonly { from: AccountId; to: AccountId; status: string }[], readSeq: number) => {
    const incoming = items.some((r) => r.from === profile.accountId && r.status === "pending");
    const outgoing = items.some((r) => r.to === profile.accountId && r.status === "pending");
    if (incoming) {
      setNotice(ASKED_YOU_TEXT);
      return;
    }
    if (outgoing) {
      rememberAsked(askedKey, profile.accountId, readSeq);
      setNotice(SENT_REQUEST_TEXT);
      return;
    }
    setNotice(CONFLICT_NEUTRAL_TEXT);
  };
  /** The one way from a list of requests to what this screen shows; `again` is the kept list after a removal. */
  const show = (read: Requests, readSeq: number, forConflict = false, again = false) => {
    // A request no newer than a friendship I removed was closed when that friendship began.
    const removed = [...removalsOf(askedKey).values()].filter((removal) => removal.done && removal.friend === profile.accountId);
    const items = read.filter((r) => !removed.some((removal) => Date.parse(r.createdAt) <= Date.parse(removal.since)));
    const newest = items
      .filter((r) => r.status === "accepted" && (r.to === profile.accountId || r.from === profile.accountId))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
    const acceptedNow = newest !== undefined;
    if (newest === undefined) acceptedSeen.current = null;
    else if (acceptedSeen.current?.id !== newest.id) {
      const session = friendsRef.current;
      acceptedSeen.current = { id: newest.id, at: session?.asked() ?? 0 };
      // Once for each: an older list cannot deny it, and a listed person may have removed me since.
      session?.reload();
    }
    setAcceptedRead(acceptedNow ? readSeq : 0);
    if (!acceptedNow && (again || canForgetFriend(askedKey, profile.accountId, readSeq))) forgetFriend(askedKey, profile.accountId);
    if (forConflict) {
      applyConflictFromList(items, readSeq);
      return;
    }
    if (items.some((r) => r.from === profile.accountId && r.status === "pending")) {
      updateListBlocked(true);
      setAsking(false);
      setNotice(ASKED_YOU_TEXT);
      return;
    }
    if (items.some((r) => r.to === profile.accountId && r.status === "pending")) {
      rememberAsked(askedKey, profile.accountId, readSeq);
      updateListBlocked(true);
      setAsking(false);
      setNotice((currentNotice) => (currentNotice === "Friend request sent." ? currentNotice : SENT_REQUEST_TEXT));
      return;
    }
    if (acceptedNow) setNotice((currentNotice) => (currentNotice === CONFLICT_NEUTRAL_TEXT ? currentNotice : FRIENDSHIP_NOTICE));
    if (!canForgetAsked(askedKey, profile.accountId, readSeq)) return;
    forgetAsked(askedKey, profile.accountId);
    updateListBlocked(false);
    if (acceptedNow) return;
    setNotice((currentNotice) =>
      currentNotice === FRIENDSHIP_NOTICE || currentNotice === SENT_REQUEST_TEXT || currentNotice === ASKED_YOU_TEXT || currentNotice === "Friend request sent."
        ? null : currentNotice,
    );
  };
  const checkOutgoing = (forConflict = false) => {
    if (typeof api.listFriendRequests !== "function") {
      if (forConflict) setNotice(CONFLICT_NEUTRAL_TEXT);
      return;
    }
    const mine = outgoingReads.current.begin();
    const readSeq = nextAskedReadSeq(askedKey);
    const stillWanted = () => signInIsCurrent() && mounted.current && outgoingReads.current.isCurrent(mine);
    void api
      .listFriendRequests()
      .then((reply) => {
        if (!stillWanted() || !Array.isArray(reply?.items)) return;
        lastRead.current = { items: reply.items, readSeq };
        show(reply.items, readSeq, forConflict);
      })
      .catch(() => {
        if (forConflict && mounted.current && outgoingReads.current.isCurrent(mine)) setNotice(CONFLICT_NEUTRAL_TEXT);
      });
  };
  const check = () => {
    const mine = reads.current.begin();
    void api
      .getProfile(profile.accountId)
      .then((fresh) => {
        if (!mounted.current || !reads.current.isCurrent(mine) || !fresh || typeof fresh !== "object" || !("accountId" in fresh)) return;
        setCurrent(fresh);
      })
      .catch((failure: unknown) => {
        // A failed read closes nothing, and neither does an answer that a newer one or unmount has overtaken (F-T-052-287, 446).
        if (!mounted.current || !reads.current.isCurrent(mine) || !(failure instanceof ApiError && failure.code === "not_found")) return;
        if (formOpen.current || (outbox?.draft(profile.accountId) ?? "") !== "") setReportOnly(true); // as in a chat
        else onGone(profile.accountId);
      });
    checkOutgoing();
  };
  // At the tap too: a card of a list that was not read again can be of somebody who is gone (D-533).
  useEffect(() => {
    check();
  }, []);
  useResync(resyncs, check);
  // My removal of this person succeeded: what belonged to that friendship is over, and so are reads under way.
  const removedCount = useSyncExternalStore(
    (heard) => subscribeRemovals(askedKey, heard),
    () => [...removalsOf(askedKey).values()].filter((removal) => removal.done && removal.friend === profile.accountId).length,
  );
  const removedSeen = useRef(removedCount);
  useEffect(() => {
    if (removedCount === removedSeen.current) return;
    removedSeen.current = removedCount;
    updateListBlocked(false);
    setNotice(null);
    if (lastRead.current === null) forgetFriend(askedKey, profile.accountId);
    else show(lastRead.current.items, lastRead.current.readSeq, false, true);
    checkOutgoing();
  }, [removedCount]);

  const send = async (picked: IntroChoice | null) => {
    if (!signInIsCurrent() || picked === null || sendLock.current) return;
    if (pressOffer.current !== null && pressOffer.current !== picked.key) {
      pressOffer.current = null;
      return;
    }
    pressOffer.current = null;
    if (!asking && !sendGuard()) return;
    sendLock.current = true;
    setSending(true);
    // Remember at the tap so reopening while in flight does not offer a duplicate hello (F-T-054-73, 146).
    outgoingReads.current.invalidate();
    startSendingAsked(askedKey, profile.accountId);
    try {
      await api.sendFriendRequest({ to: profile.accountId, ...picked.selection });
      if (!signInIsCurrent()) return;
      outgoingReads.current.invalidate();
      finishSendingAsked(askedKey, profile.accountId, true);
      updateListBlocked(true);
      setNotice("Friend request sent.");
      setAsking(false);
    } catch (failure) {
      if (!signInIsCurrent()) return;
      if (failure instanceof ApiError && failure.code === "conflict") {
        outgoingReads.current.invalidate();
        finishSendingAsked(askedKey, profile.accountId, true);
        rememberConflict(askedKey, profile.accountId);
        updateListBlocked(true);
        setNotice(CONFLICT_NEUTRAL_TEXT);
        setAsking(false);
        checkOutgoing(true);
      } else {
        finishSendingAsked(askedKey, profile.accountId, false);
        if (!confirmedAsked(askedKey, profile.accountId) && !listBlockedRef.current) setNotice(messageFor(failure));
      }
    } finally {
      sendLock.current = false;
      setSending(false);
    }
  };

  return (
    <Screen title={reportOnly ? "Report" : current.handle} onBack={reportOnly ? () => onGone(profile.accountId) : onBack}>
      {reportOnly ? (
        <SaidError text={PROFILE_GONE_REPORT_TEXT} />
      ) : (
        <>
          <View style={styles.head}>
            <PersonCircle name={current.handle} />
            <View style={styles.meta}>
              {commonLines(own, current).map((line) => (
                <Text key={line} style={look.small}>{line}</Text>
              ))}
            </View>
          </View>
          <Row>
            {current.languages.map((code) => (
              <View key={`l:${code}`} style={styles.tag}>
                <Text style={look.small}>{languageName(code)}</Text>
              </View>
            ))}
            {current.interests.map((slug) => (
              <View key={`i:${slug}`} style={styles.tag}>
                <Text style={look.small}>{interestName(slug)}</Text>
              </View>
            ))}
          </Row>
          {current.bio === undefined ? null : (
            <View style={{ gap: 2 }}>
              <Text style={look.small}>In their own words</Text>
              <Text style={look.body}>{current.bio}</Text>
            </View>
          )}
          {sent ? (
            <Notice text={noticeText ?? (friendly || refusedAsked ? CONFLICT_NEUTRAL_TEXT : SENT_REQUEST_TEXT)} live />
          ) : (
            <>
              {active === null ? null : (
                <View style={styles.preview}>
                  <Text style={look.small}>You will send:</Text>
                  <Text style={look.body}>{active.label}</Text>
                </View>
              )}
              <Button
                key={sendKey}
                label={asking ? "Send this question" : DISCOVERY_LABELS.sendRequest}
                disabled={active === null || sending}
                busy={sending}
                onPressIn={() => {
                  pressOffer.current = active?.key ?? null;
                  sendGuard.pressIn();
                }}
                onPressOut={sendGuard.pressOut}
                onTouchStart={() => {
                  pressOffer.current = active?.key ?? null;
                  sendGuard.touchStart?.();
                }}
                {...(sendGuard.touchEnd === undefined ? {} : { onTouchEnd: sendGuard.touchEnd })}
                onTouchCancel={() => {
                  pressOffer.current = null;
                  sendGuard.touchCancel?.();
                }}
                onPress={() => void send(active)}
              />
              <Notice text={noticeText} live />
              <Row>
                {asking ? null : (
                  <Button key="other" label="Choose other words" kind="link" expanded={choosingHello} disabled={sending} onPress={() => setChoosingHello((open) => !open)} />
                )}
                <Button
                  key="ask"
                  label="Ask a question"
                  kind="secondary"
                  expanded={asking}
                  disabled={sending}
                  onPress={() => {
                    setChoosingHello(false);
                    setAsking((open) => !open);
                  }}
                />
              </Row>
              {asking ? (
                <Row>
                  {questions.map((item) => (
                    <Chip
                      key={item.key}
                      label={item.label}
                      selected={questionKey === item.key}
                      disabled={sending}
                      onPress={() => {
                        pressOffer.current = null;
                        setQuestionKey(item.key);
                      }}
                    />
                  ))}
                </Row>
              ) : choosingHello ? (
                <>
                  <Text style={look.strong}>{DISCOVERY_LABELS.chooseIntro}</Text>
                  <Row>
                    {choices.map((item) => (
                      <Chip
                        key={item.key}
                        label={item.label}
                        selected={choice?.key === item.key}
                        disabled={sending}
                        onPress={() => {
                          pressOffer.current = null;
                          setChoiceKey(item.key);
                        }}
                      />
                    ))}
                  </Row>
                </>
              ) : null}
            </>
          )}
          {practice === null ? null : <PracticePart key={profile.accountId} door={practice} profile={profile} own={own} />}
        </>
      )}
      {/* One filled button per form (F-T-054-95): friend-request send and report send are separate forms. */}
      <SafetyPanel
        losesChat={friendly && !reportOnly}
        api={api}
        target={{ accountId: profile.accountId, context: "profile" }}
        onBlocked={onBlocked}
        name={reportOnly ? null : current.handle}
        onOpenChange={(open) => (formOpen.current = open)}
        outbox={outbox}
        {...(blockPeer === undefined ? {} : { blockPeer })}
      />
    </Screen>
  );
}

const useStyles = themed((c) => ({
  head: { flexDirection: "row", alignItems: "center", gap: space.medium },
  meta: { flex: 1, gap: 2 },
  preview: { gap: 2 },
  tag: { backgroundColor: c.tint, borderRadius: radius.round, paddingVertical: 4, paddingHorizontal: space.small },
}));
