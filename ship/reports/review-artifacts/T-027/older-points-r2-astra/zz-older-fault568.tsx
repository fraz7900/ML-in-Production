import type { AccountId, Friendship, ProfileCard } from "@yaarian/shared";
import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { AppState, Pressable, StyleSheet, Text, View } from "react-native";

import type { ApiClient } from "../src/api/client";
import { MAX_LIST_ITEMS, PATHS } from "../src/api/endpoints";
import { ApiError } from "../src/api/errors";
import { callRuntimeFor, startCallHandler } from "../src/calls/callScope";
import { refreshOnSocketStatus, watchForeground } from "../src/calls/refreshTriggers";
import { CALL_START_ENABLED } from "../src/calls/rollout";
import type { AppEnvironment } from "../src/config";
import { EventBus } from "../src/events/bus";
import { connectEvents, type SocketStatus } from "../src/events/eventSocket";
import { eventsUrl } from "../src/events/serverEvents";
import { messageFor, useLoader, type Loaded } from "../src/hooks/useLoader";
import { useResync } from "../src/hooks/useResync";
import { practiceRuntimeFor } from "../src/practice/practiceScope";
import { ChatScreen } from "../src/screens/ChatScreen";
import { DiscoveryScreen } from "../src/screens/DiscoveryScreen";
import { FriendsScreen } from "../src/screens/FriendsScreen";
import { ProfileSetupScreen } from "../src/screens/ProfileSetupScreen";
import { RequestsScreen } from "../src/screens/RequestsScreen";
import { SettingsHome } from "../src/screens/NotYet";
import { UpdateCover, useFullScreenUp } from "../src/screens/UpdateCover";
import type { StoredSession } from "../src/session/sessionStore";
import type { UpdateNotice, UpdateState } from "../src/session/updateNotice";
import { createJoinedRefresh } from "../src/sync/joinedRefresh";
import type { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { PracticeLayer } from "../src/ui/PracticeLayer";
import type { Reported } from "../src/ui/PracticeReport";
import { Button, Notice, Screen } from "../src/ui/kit";
import { LateReportThanks, REPORT_THANKS_TEXT } from "../src/ui/ReportPanel";
import { SafetyNotices } from "../src/ui/SafetyNotices";
import { Underneath } from "../src/ui/Underneath";
import { UpdateContext } from "../src/ui/updateContext";
import { space, TOUCH_HEIGHT, type } from "../src/ui/theme";
import { themed } from "../src/ui/useStyles";
import { CHAT_GONE_TEXT } from "../src/viewmodel/goneTexts";
import { createLatestOnly } from "../src/viewmodel/latestOnly";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { UPDATE_LINE } from "../src/viewmodel/updateTexts";
import { cancelSendingAsked, clearAskedRequests } from "../src/viewmodel/askedRequests";
import {
  clearRemovals, dismissRemovalFailure, markRemovalSaid, onRemovalSettled, removalsOf, removedText, restartRemovalOver, subscribeRemovals, unmarkRemovalOver, unmarkRemovalSaid, type RemovalOutcome,
} from "../src/viewmodel/unfriend";

type Tab = "friends" | "discover" | "requests" | "settings";
const TABS: readonly { key: Tab; label: string }[] = [
  { key: "friends", label: "Friends" },
  { key: "discover", label: "Find friends" },
  { key: "requests", label: "Requests" },
  { key: "settings", label: "Settings" },
];

export interface SignedInAppProps {
  api: ApiClient;
  session: StoredSession;
  /** The validated `ws(s)://` backend origin (derived from the validated https origin in production). */
  wsOrigin: string;
  onSignOut: () => void;
  /** "Delete my account", at the bottom of Settings (T-052). */
  onDelete?: () => void;
  /** A storage problem to show (e.g. the session could not be saved on this phone). */
  notice?: string | null;
  /** `info` while the save is still pending; `error` (the default) when it failed. */
  noticeTone?: "info" | "error";
  /** The app owner's session scope (its pinned client and event bus); without one the app pins its own. */
  scope?: SessionScope;
  /** The build environment for call credentials (null or absent: they fail closed). */
  environment?: AppEnvironment | null;
  /** Called each time the event socket opens: the moment the phone is really online. */
  onOnline?: () => void;
  /** Called when an open event socket has stood for a while (F-T-048-509). */
  onStood?: () => void;
  /**
   * Called when the connection is not to be had: an accepted socket is lost (`accepted = true`, however short it stood),
   * or three in a row have failed without being accepted (`accepted = false`, D-351). The caller decides what follows.
   */
  onRefused?: (accepted?: boolean) => void;
  /** A question that lies over the whole app, which stays running under it (T-048). */
  cover?: ReactNode;
  /** Whether our server has said that this app is too old (T-051 H12b). */
  update?: UpdateState;
  onUpdateNotNow?: () => void;
  /** The notice that these screens belong to: what it refused is read again when it goes (F-T-051-239, 256). */
  follows?: UpdateNotice | null;
  /** A call's screen beneath is out of a screen reader's reach. */
  callsOut?: boolean;
}

const REFUSALS_BEFORE_ASKING = 3;
const neverChanges = () => () => undefined;
const noThanks = () => null;
const noOpenForm = () => false;

/** The whole of the signed-in app: every screen within follows this notice (F-T-051-238). */
function Root({ follows, children }: { follows: UpdateNotice | null; children: ReactNode }) {
  const styles = useStyles();
  return (
    <UpdateContext.Provider value={follows}>
      <View style={styles.root}>{children}</View>
    </UpdateContext.Provider>
  );
}

function TabButton({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} style={[styles.tab, selected && styles.tabActive]} onPress={onPress}>
      <Text maxFontSizeMultiplier={1.3} style={[styles.tabText, selected && styles.tabTextActive]}>{label}</Text>
    </Pressable>
  );
}

function WaitScreen({ title, state, onSignOut, onBack }: { title: string; state: Pick<Loaded<unknown>, "error" | "reload">; onSignOut?: () => void; onBack?: () => void }) {
  return (
    <Screen title={title} {...(onBack === undefined ? {} : { onBack })}>
      <Notice text={state.error ?? "Loading…"} tone={state.error === null ? "info" : "error"} />
      {state.error === null ? null : <Button label="Try again" onPress={state.reload} />}
      {onSignOut === undefined ? null : <Button label="Sign out on this phone" kind="secondary" onPress={onSignOut} />}
    </Screen>
  );
}

/** Simple state-based navigation (the pinned dependencies have no navigation library). */
export function SignedInApp({ api: rootApi, session, wsOrigin, onSignOut, onDelete, notice = null, noticeTone = "error", scope, environment = null, onOnline, onStood, onRefused, cover = null, update = "none", onUpdateNotNow = () => undefined, follows = null, callsOut = false }: SignedInAppProps) {
  const styles = useStyles();
  // Everything this session starts is pinned to ITS token: work still running after a sign-out and a new
  // registration can only ever reach the old (now invalid) account, never the new one.
  const api = useMemo(() => scope?.api ?? rootApi.forSession(session.sessionToken), [scope, rootApi, session.sessionToken]);
  const [tab, setTab] = useState<Tab>("friends");
  const [editingProfile, setEditingProfile] = useState(false);
  const [editProfile, setEditProfile] = useState<
    { kind: "loading" } | { kind: "error"; message: string } | { kind: "loaded"; profile: ProfileCard }
  >({ kind: "loading" });
  const editSession = useRef(0);
  const editDirtyRef = useRef(false);
  const updateEditDirty = (dirty: boolean) => {
    editDirtyRef.current = dirty;
  };
  const [editSaving, setEditSaving] = useState(false);
  const editSavingRef = useRef(false);
  const updateEditSaving = (saving: boolean) => {
    editSavingRef.current = saving;
    setEditSaving(saving);
  };
  useEffect(() => {
    scope?.owned("askedRequests", () => {
      const clear = () => { clearAskedRequests(scope); clearAskedRequests(api); clearRemovals(scope); };
      return { hold: () => cancelSendingAsked(scope), close: clear, finish: async () => clear() };
    });
  }, [scope, api]);
  const [pendingTab, setPendingTab] = useState<Tab | null>(null);
  const loadEditProfile = () => {
    const mine = (editSession.current += 1);
    updateEditDirty(false);
    setEditSaving(false);
    setPendingTab(null);
    setEditProfile({ kind: "loading" });
    void api.getMyProfile().then(
      (loaded) => {
        if (editSession.current === mine) setEditProfile({ kind: "loaded", profile: loaded });
      },
      (failure: unknown) => {
        if (editSession.current === mine) setEditProfile({ kind: "error", message: messageFor(failure) });
      },
    );
  };
  const openEditProfile = () => {
    setEditingProfile(true);
    loadEditProfile();
  };
  const closeEditProfile = () => {
    editSession.current += 1;
    updateEditDirty(false);
    setEditSaving(false);
    setPendingTab(null);
    setEditingProfile(false);
  };
  const [chatWith, setChatWith] = useState<Friendship | null>(null);
  const [socketStatus, setSocketStatus] = useState<SocketStatus>("connecting");
  const bus = useMemo(() => scope?.bus ?? new EventBus(), [scope]);
  const friendsAsked = useRef(0);
  const friendsAnsweredAt = useRef(0);
  const chatOpenedAt = useRef(0);
  const friends = useLoader(
    () => {
      const askedAt = ++friendsAsked.current;
      return api.listFriends().then((list) => {
        if (askedAt > friendsAnsweredAt.current) friendsAnsweredAt.current = askedAt;
        return list;
      });
    },
    { follows },
  );
  // An app of a version that is refused gets no catalog, so one that a new start reads answers the notice (239).
  const catalog = useLoader(() => (follows === null ? api.getCatalog() : follows.counting(() => api.getCatalog())), { follows });
  const profile = useLoader(() => api.getMyProfile(), { follows });
  const { reload: reloadFriends } = friends;
  // Each time the socket opens or the app comes back, what is shown of other people is read again (F-T-052-252): the
  // friends and the open chat at once, the rest joined into one reading (joinedRefresh).
  const [catchUps, setCatchUps] = useState(0);
  const [resyncs, setResyncs] = useState(0);
  const catchUp = () => {
    setCatchUps((count) => count + 1);
    reloadFriends({ silent: true });
  };
  const catchUpRef = useRef(catchUp);
  catchUpRef.current = catchUp;
  const socketOpen = useRef(false);
  const joined = useMemo(
    () => createJoinedRefresh(() => catchUpRef.current(), () => setResyncs((count) => count + 1), () => socketOpen.current),
    [],
  );
  useEffect(() => joined.stop, [joined]);
  useEffect(
    () =>
      watchForeground(AppState, () => {
        practiceRef.current?.foreground();
        joined.returned();
      }),
    [joined],
  );
  /** Why a chat or a friend went, or did not; said on "Friends" until the person moves on. */
  const [said, setSaid] = useState<{ text: string; about?: Friendship; asked?: number } | null>(null);
  const removalKey = scope ?? api;
  const removals = useSyncExternalStore(
    (heard) => subscribeRemovals(removalKey, heard),
    () => removalsOf(removalKey),
  );
  /** Chats that closed as gone, each with the number of the newest read of the friends then. */
  const [closedAt, setClosedAt] = useState<ReadonlyMap<Friendship["id"], number>>(new Map());
  // A removed friendship never comes back under the same id, so no read, however old, can bring it back. One whose chat
  // closed as gone comes back only with a list asked for after that.
  const shownFriends: typeof friends =
    friends.data?.items === undefined ? friends : { ...friends, data: { ...friends.data, items: friends.data.items.filter((item) => !removals.get(item.id)?.done && friendsAnsweredAt.current > (closedAt.get(item.id) ?? -1)) } };
  const sessionFriends = {
    items: shownFriends.data?.items,
    full: (friends.data?.items?.length ?? 0) >= MAX_LIST_ITEMS,
    asked: () => friendsAsked.current,
    answered: friendsAnsweredAt.current,
    reload: () => reloadFriends({ silent: true }),
  };
  // Words about an old friendship do not stand beside a new one with the same person, nor "… any more" beside the old one.
  const replaced = shownFriends.data?.items?.some((item) => item.friend === said?.about?.friend && (item.id !== said?.about?.id || said?.text === removedText(item.friendHandle))) === true;
  useEffect(() => {
    if (replaced) setSaid(null);
  }, [replaced]);
  // A friendship that is shown was not removed, so nothing was said of it, whether the words still stand or not:
  // a success can say it. A new friendship with the same person leaves the old one's mark.
  useEffect(() => {
    for (const [id, removal] of removals) {
      if (removal.said && friends.data?.items?.some((item) => item.id === id)) unmarkRemovalSaid(removalKey, id);
    }
  }, [friends.data, removals, closedAt]);
  useEffect(() => restartRemovalOver(removalKey), [removalKey]);
  // A list asked for after a chat learned it was over, and holding it, takes that back.
  useEffect(() => {
    for (const [id, { overAt }] of removals) {
      if (overAt !== undefined && friendsAnsweredAt.current > overAt && friends.data?.items?.some((item) => item.id === id)) unmarkRemovalOver(removalKey, id);
    }
  }, [friends.data, removals]);
  // "Please try again" about somebody a whole list no longer holds becomes the plain words.
  const failedFor = said?.about;
  const endedAfterAll = failedFor !== undefined && said?.text !== removedText(failedFor.friendHandle) && removals.get(failedFor.id)?.tried === true &&
    friendsAnsweredAt.current > (said?.asked ?? 0) && // asked for after the failure
    friends.data?.items !== undefined && friends.data.items.length < MAX_LIST_ITEMS && !friends.data.items.some((item) => item.id === failedFor.id);
  useEffect(() => {
    if (!endedAfterAll || failedFor === undefined) return;
    setSaid({ text: removedText(failedFor.friendHandle), about: failedFor });
    markRemovalSaid(removalKey, failedFor.id);
    const asked = friendsAsked.current; // as for a chat that closed: an older list does not bring the friend back
    setClosedAt((current) => new Map(current).set(failedFor.id, asked));
  }, [endedAfterAll]);
  const openId = chatWith?.id;
  // A failure that was seen in its chat goes when the person leaves that chat.
  useEffect(() => (openId === undefined ? undefined : () => dismissRemovalFailure(removalKey, openId)), [removalKey, openId]);
  // Calls exist only inside a scope (its 401 and sign-out fences own the call); without one there are none.
  const callOptions = { selfId: session.accountId, environment };
  const runtime = scope === undefined ? null : callRuntimeFor(scope, callOptions);
  const runtimeRef = useRef(runtime);
  runtimeRef.current = runtime;
  // The asker's side of practice calls, after the call runtime so that it hears events second. Null while switched off.
  const practice = scope === undefined ? null : practiceRuntimeFor(scope, { selfId: session.accountId, calls: runtime });
  const practiceRef = useRef(practice);
  practiceRef.current = practice;
  const onOnlineRef = useRef(onOnline);
  onOnlineRef.current = onOnline;
  const onStoodRef = useRef(onStood);
  onStoodRef.current = onStood;
  const onRefusedRef = useRef(onRefused);
  onRefusedRef.current = onRefused;
  const blockPeer = runtime === null ? undefined : (accountId: AccountId) => runtime.controller.blockPeer(accountId);
  const calls = runtime?.controller ?? null;
  // "Please update": after a question of the person's own, and only when no call or practice screen is up.
  const due = update === "shown" && cover === null;
  const busy = useFullScreenUp(due ? calls : null, due ? practice : null); // nothing is watched without a notice to show
  const updating = due && !busy;
  const over = updating ? <UpdateCover onNotNow={onUpdateNotNow} /> : cover;
  const covered = over !== null; // what lies beneath is out of reach (F-T-048-371)
  // A block or a report that failed out of sight (F-T-033-541): one box, on whatever screen is shown.
  const outbox = scope === undefined ? null : safetyOutboxFor(scope);
  const notices = outbox === null ? null : <SafetyNotices outbox={outbox} covered={covered} {...(blockPeer === undefined ? {} : { blockPeer })} />;
  const waitingThanks = useSyncExternalStore(outbox?.subscribe ?? neverChanges, outbox?.getWaitingThanks ?? noThanks);
  const hasOpenForm = useSyncExternalStore(outbox?.subscribe ?? neverChanges, outbox?.hasOpenForm ?? noOpenForm);
  const shownFor = useRef<{ outbox: typeof outbox; id: number } | null>(null);
  const outboxSeq = useRef(0);
  const outboxIds = useRef(new WeakMap<object, number>());
  const outboxKey = outbox === null ? 0 : (outboxIds.current.get(outbox) ?? (() => { const next = ++outboxSeq.current; outboxIds.current.set(outbox, next); return next; })());
  // Only the screen that said a receipt keeps displaying it after it is marked said; a rebuilt screen shows nothing.
  const visibleThanks =
    outbox === null || waitingThanks === null || hasOpenForm
      ? null
      : !waitingThanks.said || (shownFor.current?.outbox === outbox && shownFor.current.id === waitingThanks.id)
        ? waitingThanks
        : null;
  const prevPlace = useRef({ tab, chatWith });
  useEffect(() => {
    if (prevPlace.current.tab === tab && prevPlace.current.chatWith === chatWith) return;
    prevPlace.current = { tab, chatWith };
    outbox?.clearThanksIfSaid();
  }, [outbox, tab, chatWith]);
  useEffect(
    () =>
      outbox?.subscribe(() => {
        if (outbox.hasOpenForm()) outbox.clearThanksIfSaid();
      }),
    [outbox],
  );
  useEffect(
    () =>
      outbox?.onSent(
        (request, unseen) => {
          if (unseen && request.kind === "block") reloadFriends();
        },
        { fallback: true },
      ),
    [outbox, reloadFriends],
  );
  // Fixed key keeps CallLayer mounted across chat/tabs, so its open form and lines survive (F-T-041-1001, 1944).
  const callLayer =
    scope === undefined ? null : <CallLayer key="calls" scope={scope} api={api} friends={shownFriends.data?.items ?? []} notices={notices} unreachable={callsOut} {...callOptions} />;

  // The card's "Report or block". `of`: a panel never outlives the session it was opened in.
  const [panelFor, setPanelFor] = useState<(Reported & { of: unknown }) | null>(null);
  const reported = panelFor !== null && panelFor.of === practice ? panelFor : null;
  const nameReads = useRef(createLatestOnly());
  useResync(resyncs, () => {
    if (reported === null) return;
    // The card's panel stays for its report; only the name of a person who is gone leaves it.
    const mine = nameReads.current.begin();
    void api.getProfile(reported.accountId).catch((failure: unknown) => {
      if (!nameReads.current.isCurrent(mine) || !(failure instanceof ApiError && failure.code === "not_found")) return;
      setPanelFor((now) => (now?.requestId === reported.requestId ? { ...now, name: null } : now));
    });
  });
  const reporting =
    blockPeer === undefined || outbox === null
      ? null
      : {
          api,
          outbox,
          blockPeer,
          open: reported,
          set: (next: Reported | null) => {
            setPanelFor(next === null ? null : { ...next, of: practice });
            practice?.answer.covered(next !== null); // first told: after Close the card is read before it is drawn
          },
        };
  // Under the call's screen, which is drawn after it. Nothing while switched off.
  const practiceLayer = <PracticeLayer key="practice" practice={practice} calls={calls} reporting={reporting} silenced={covered} />;

  useEffect(
    () => {
      let accepted = false; // the open connection was accepted by the server: its loss is news at once
      let refusals = 0; // connections since the last that stood: failed without being accepted
      return connectEvents({
        url: eventsUrl(wsOrigin, PATHS.events),
        token: session.sessionToken,
        onForeground: (listener) => watchForeground(AppState, listener),
        onEvent: (event) => {
          bus.publish(event);
          // Friendship changes are handled here, not by whichever screen happens to be mounted.
          const accepted = event.type === "friend.request.updated" && event.request.status === "accepted";
          if (accepted || event.type === "block.applied") reloadFriends();
        },
        onStatus: (status) => {
          setSocketStatus(status);
          socketOpen.current = status === "open";
          refreshOnSocketStatus(runtimeRef.current, status); // a cancel or end lost in a socket gap is re-read over REST
          if (status === "closed") {
            if (accepted) onRefusedRef.current?.(true);
            else if (++refusals === REFUSALS_BEFORE_ASKING) onRefusedRef.current?.(false);
            accepted = false;
          }
          if (status === "open") {
            accepted = true;
            joined.opened();
            practiceRef.current?.online();
            onOnlineRef.current?.();
          }
        },
        onStood: () => {
          refusals = 0;
          onStoodRef.current?.();
        },
      });
    },
    [bus, session.sessionToken, wsOrigin, reloadFriends, joined],
  );

  const leaveChat = () => {
    setChatWith(null);
    reloadFriends();
  };

  const openChat = (friendship: Friendship, fromAnswer = false) => {
    chatOpenedAt.current = fromAnswer ? friendsAsked.current : 0;
    setSaid(null);
    setChatWith(friendship);
  };
  const tabRef = useRef(tab);
  const chatWithRef = useRef(chatWith);
  const coveredRef = useRef(covered);
  const navGen = useRef(0);
  const pendingLanding = useRef<{ from: AccountId; gen: number } | null>(null);
  if (tabRef.current !== tab || chatWithRef.current !== chatWith || coveredRef.current !== covered) {
    navGen.current += 1;
    pendingLanding.current = null;
    tabRef.current = tab;
    chatWithRef.current = chatWith;
    coveredRef.current = covered;
  }
  const acceptedQuestion = (request: { from: AccountId; friendship?: Friendship }) => {
    if (tabRef.current !== "requests" || coveredRef.current || chatWithRef.current !== null) return;
    // Prefer the friendship returned directly on accept (works past the 200-friend list cap, F-T-055-153).
    if (request.friendship !== undefined) {
      pendingLanding.current = null;
      openChat(request.friendship, true);
      return;
    }
    // Older server without `friendship`: reuse the single `friends` LoaderStore read triggered by `onFriendsChanged()` (F-T-055-152, 155).
    pendingLanding.current = { from: request.from, gen: navGen.current };
  };
  useEffect(() => {
    const target = pendingLanding.current;
    if (target === null) return;
    if (navGen.current !== target.gen || tabRef.current !== "requests" || coveredRef.current || chatWithRef.current !== null) {
      pendingLanding.current = null;
      return;
    }
    if (friends.data === null) {
      if (!friends.loading) pendingLanding.current = null;
      return;
    }
    const created = shownFriends.data?.items.find((item) => item.friend === target.from);
    if (created !== undefined) {
      pendingLanding.current = null;
      openChat(created);
      return;
    }
    if (!friends.loading) pendingLanding.current = null;
  }, [friends.data, friends.loading, friends.error]);
  const closeGoneChat = () => {
    const gone = chatWith?.id;
    friends.set((current) => ({ items: (current?.items ?? []).filter((item) => item.id !== gone) }));
    setTab("friends");
    const asked = friendsAsked.current; // before leaveChat reads again
    if (chatWith !== null) setClosedAt((current) => new Map(current).set(chatWith.id, asked));
    if (chatWith !== null && removalsOf(removalKey).get(chatWith.id)?.tried === true) {
      setSaid({ text: removedText(chatWith.friendHandle), about: chatWith });
      markRemovalSaid(removalKey, chatWith.id);
    } else setSaid({ text: CHAT_GONE_TEXT });
    leaveChat();
  };
  /** Also heard after the chat was left: only the refs say what is shown now. */
  const onSettled = (friendship: Friendship, outcome: RemovalOutcome) => {
    const entry = removalsOf(removalKey).get(friendship.id);
    const open = chatWithRef.current;
    const onFriends = open === null && tabRef.current === "friends";
    const asked = friendsAsked.current; // before the read below: only a list asked for after the failure counts
    if (outcome !== "done") {
      if (outcome === "unknown") reloadFriends();
      // With no chat open and "Friends" shown it is said there; else it waits in its own chat.
      if (onFriends && entry?.failure) {
        setSaid({ text: entry.failure, about: friendship, asked });
        dismissRemovalFailure(removalKey, friendship.id);
      }
      return;
    }
    if (open?.id === friendship.id) {
      setTab("friends");
      leaveChat();
    } else {
      reloadFriends();
      if (!onFriends) return;
    }
    if (entry?.said === true) return;
    setSaid({ text: removedText(friendship.friendHandle), about: friendship });
    markRemovalSaid(removalKey, friendship.id);
  };
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;
  useEffect(() => onRemovalSettled(removalKey, (friendship, outcome) => onSettledRef.current(friendship, outcome)), [removalKey]);
  // Only a list asked for after the chat opened (or the accept), and short enough to be whole, shows that a friendship is over.
  const listed = friends.data?.items;
  const unlisted =
    chatWith !== null &&
    listed !== undefined &&
    friendsAnsweredAt.current > chatOpenedAt.current &&
    listed.length < MAX_LIST_ITEMS &&
    !listed.some((item) => item.id === chatWith.id);

  // A storage problem (e.g. the new session could not be saved) must be visible on every screen, not only the tabs.
  const banner = (
    <Fragment key="banner">
      <Notice text={notice} tone={noticeTone} />
      {visibleThanks === null || outbox === null ? null : (
        <LateReportThanks
          key={`${outboxKey}-${visibleThanks.id}`}
          id={visibleThanks.id}
          text={REPORT_THANKS_TEXT}
          alreadySaid={visibleThanks.said}
          onSaid={(id) => {
            shownFor.current = { outbox, id };
            outbox.markThanksSaid(id);
          }}
        />
      )}
    </Fragment>
  );

  // Drawn last, over everything; what is underneath stays mounted and takes `covered` from its `Underneath`.
  // One key in every branch: the question is not built anew when the screen beneath changes (F-T-048-372).
  const question = covered ? (
    <View key="question" style={StyleSheet.absoluteFill}>
      {over}
    </View>
  ) : null;
  // While the person has lifted the notice: in the room above each screen's title.
  const updateLine =
    update === "lifted" ? (
      <View style={styles.updateLine} pointerEvents="none">
        <Notice text={UPDATE_LINE} tone="error" />
      </View>
    ) : null;

  // A missing profile (404 not_found, always the case right after registration) needs the setup screen.
  if (profile.errorCode === "not_found") {
    return (
      <Root follows={follows}>
        <Underneath calls={calls} panel={covered}>
          {updateLine}
          {catalog.data === null ? (
            <WaitScreen title="Set up your profile" state={catalog} onSignOut={onSignOut} />
          ) : (
            <ProfileSetupScreen api={api} catalog={catalog.data} onSaved={(saved) => profile.set(saved)} onSignOut={onSignOut} />
          )}
          {banner}
        </Underneath>
        {callLayer}
        {question}
      </Root>
    );
  }
  if (profile.data === null) {
    return (
      <Root follows={follows}>
        <Underneath calls={calls} panel={covered}>
          {updateLine}
          <WaitScreen title="Yaarian" state={profile} onSignOut={onSignOut} />
          {banner}
        </Underneath>
        {callLayer}
        {question}
      </Root>
    );
  }

  // No confirmed consent state reaches this screen yet (the consent UI is parked), so no Call button is offered until it does.
  const onCall = chatWith === null ? undefined : startCallHandler(runtime, chatWith, CALL_START_ENABLED, null);
  if (chatWith !== null) {
    return (
      <Root follows={follows}>
        <Underneath calls={calls} practice={practice} panel={reported !== null || covered}>
          {updateLine}
          <ChatScreen
            api={api}
            me={session.accountId}
            friendship={chatWith}
            bus={bus}
            onBack={leaveChat}
            resyncs={catchUps}
            unlisted={unlisted}
            onGone={closeGoneChat}
            removals={removalKey}
            readsAsked={() => friendsAsked.current}
            onBlocked={leaveChat}
            outbox={outbox}
            {...(blockPeer === undefined ? {} : { blockPeer })}
            {...(onCall === undefined ? {} : { onCall })}
          />
          {banner}
        </Underneath>
        {practiceLayer}
        {callLayer}
        {question}
      </Root>
    );
  }

  return (
    <Root follows={follows}>
      <Underneath calls={calls} practice={practice} panel={reported !== null || covered}>
        {updateLine}
        {tab === "friends" ? <FriendsScreen friends={shownFriends} onOpen={openChat} gone={replaced ? null : (said?.text ?? null)} /> : null}
        {tab === "discover" ? (
          catalog.data === null ? (
            <WaitScreen title="Find friends" state={catalog} onSignOut={onSignOut} />
          ) : (
            <DiscoveryScreen friends={sessionFriends} api={api} scope={scope} resyncs={resyncs}catalog={catalog.data} own={profile.data} outbox={outbox} practice={practice} {...(blockPeer === undefined ? {} : { blockPeer })} />
          )
        ) : null}
        {tab === "requests" ? <RequestsScreen api={api} resyncs={resyncs} me={session.accountId} bus={bus} onFriendsChanged={reloadFriends} onAcceptedQuestion={acceptedQuestion} scope={scope} /> : null}
        {tab === "settings" ? (
          editingProfile ? (
            catalog.data === null ? (
              <WaitScreen title="Edit your profile" state={catalog} onBack={closeEditProfile} />
            ) : editProfile.kind !== "loaded" ? (
              <WaitScreen
                title="Edit your profile"
                state={{ error: editProfile.kind === "error" ? editProfile.message : null, reload: loadEditProfile }}
                onBack={closeEditProfile}
              />
            ) : (
              <ProfileSetupScreen
                key={editSession.current}
                api={api}
                catalog={catalog.data}
                initial={editProfile.profile}
                onBack={closeEditProfile}
                onDirtyChange={updateEditDirty}
                onSavingChange={updateEditSaving}
                pendingLeave={pendingTab !== null}
                onCancelLeave={() => setPendingTab(null)}
                onConfirmLeave={() => {
                  const next = pendingTab;
                  setPendingTab(null);
                  closeEditProfile();
                  if (next !== null) setTab(next);
                }}
                onSaved={(() => {
                  const asked = editSession.current;
                  return (saved) => {
                    profile.set(saved);
                    if (editSession.current === asked) closeEditProfile();
                  };
                })()}
              />
            )
          ) : (
            <SettingsHome onSignOut={onSignOut} onDelete={onDelete} onEditProfile={openEditProfile} practiceOwn={practice?.own ?? null} />
          )
        ) : null}
        {banner}
        {socketStatus === "update_required" ? <Notice text="Please update Yaarian to keep receiving live updates." tone="error" /> : null}
        {/* Under a full screen nothing is reached, the tabs neither (F-T-033-704). */}
        <View style={styles.tabs}>
          {TABS.map((item) => (
            <TabButton
              key={item.key}
              label={item.label}
              selected={tab === item.key}
              onPress={() => {
                if (editingProfile && (editSaving || editSavingRef.current)) return;
                if (editingProfile && editDirtyRef.current) {
                  setPendingTab(item.key);
                  return;
                }
                setSaid(null);
                closeEditProfile();
                setTab(item.key);
              }}
            />
          ))}
        </View>
      </Underneath>
      {practiceLayer}
      {callLayer}
      {question}
    </Root>
  );
}

const useStyles = themed((c) => ({
  root: { flex: 1, backgroundColor: c.page },
  updateLine: { paddingTop: 36, paddingHorizontal: 16, paddingBottom: 4, alignItems: "center" },
  tabs: { flexDirection: "row", backgroundColor: c.page, borderTopWidth: 1, borderTopColor: c.divider },
  tab: { flex: 1, minHeight: TOUCH_HEIGHT, justifyContent: "center", alignItems: "center", paddingHorizontal: 4, paddingVertical: space.small, borderTopWidth: 2, borderTopColor: "transparent" },
  tabActive: { borderTopColor: c.action },
  tabText: { color: c.greyText, fontSize: type.small, textAlign: "center" },
  tabTextActive: { color: c.action, fontWeight: "700" },
}));
