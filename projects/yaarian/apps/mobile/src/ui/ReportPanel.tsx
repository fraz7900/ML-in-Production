import type { AccountId, CallId, MessageId, ReportCategory, ReportContext } from "@yaarian/shared";
import { useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, Platform, Text, View } from "react-native";

import { ApiError } from "../api/errors";
import { errorText } from "../viewmodel/errorText";
import type { ApiClient } from "../api/client";
import { BLOCK_CHAT_TEXT, BLOCK_FAILED_TEXT, BLOCK_REPORT_FIRST_TEXT, BLOCKED_TEXT, blockFailureText, runBlock } from "../viewmodel/block";
import {
  keyOf, personOf, refusedAsItIs, wordsTooLong, type BlockPeer, type SafetyOutbox, type SafetyRequest,
} from "../viewmodel/safetyOutbox";
import { Button, Chip, Notice, Row } from "./kit";
import { useText } from "./useStyles";
import { ReportWords } from "./ReportWords";
import { elapsed, useTapGuard } from "./tapGuard";
import { CoveredContext } from "./Underneath";
import { useBackButton } from "./useBackButton";
import { CALL_TAP_GUARD_MS } from "./useCallArrival";
import { useSpoken } from "./useSpoken";

export const BLOCK_CONFIRM_TEXT = "You won't see or reach each other any more. You can't undo this.";

function BlockLine({ text }: { text: string }) {
  const [shown, setShown] = useState(false);
  useEffect(() => setShown(true), []);
  return <Notice text={shown ? text : null} live />;
}

export function BlockBack({ onKeep, losesChat, reportFirst }: { onKeep: () => void; losesChat: boolean; reportFirst: boolean }) {
  useBackButton(onKeep);
  const lines = [BLOCK_CONFIRM_TEXT];
  if (losesChat) lines.push(BLOCK_CHAT_TEXT);
  if (losesChat && reportFirst) lines.push(BLOCK_REPORT_FIRST_TEXT);
  useSpoken(lines.join(" "));
  return <>{lines.map((line) => <BlockLine key={line} text={line} />)}</>;
}

const CATEGORIES: readonly { value: ReportCategory; label: string }[] = [
  { value: "harassment", label: "Harassment" },
  { value: "hate", label: "Hate" },
  { value: "sexual_content", label: "Sexual content" },
  { value: "minor_safety", label: "Someone under 18" },
  { value: "threats_or_violence", label: "Threats or violence" },
  { value: "self_harm", label: "Self-harm" },
  { value: "spam_or_scam", label: "Spam or scam" },
  { value: "impersonation", label: "Impersonation" },
  { value: "other", label: "Other" },
];

export interface SafetyTarget {
  accountId: AccountId;
  context: ReportContext;
  messageId?: MessageId;
  callId?: CallId;
}

/** One line of the panel; `failed` is the request whose failure it says. */
interface Line {
  text: string | null;
  failed: string | null;
}
type Lines = Readonly<Record<SafetyRequest["kind"], Line>>;
const NO_LINE: Line = { text: null, failed: null };
const NO_LINES: Lines = { block: NO_LINE, report: NO_LINE };
const neverChanges = () => () => undefined;
const noneOnWay = () => false;

export const REPORT_WORDS_REFUSED_TEXT =
  "Your report was not accepted. Please shorten or change your words and send it again.";

export const REPORT_WORDS_LONG_TEXT = "Your report was not sent: your words are too long. Please shorten them.";
export const REPORT_THANKS_TEXT = "Thanks, we received your report.";

export function LateReportThanks({
  id,
  text,
  alreadySaid = false,
  onSaid,
}: {
  id?: number;
  text: string;
  alreadySaid?: boolean;
  onSaid?: (id: number) => void;
}) {
  const covered = useContext(CoveredContext);
  const hidden = covered();
  const [saidAtMount] = useState(alreadySaid);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!saidAtMount && !hidden) {
      setShown(true);
      if (id !== undefined) onSaid?.(id);
    }
  }, [saidAtMount, hidden, id, onSaid]);
  useSpoken(!saidAtMount && (shown || !hidden) ? text : null);
  return <Notice text={!saidAtMount && shown ? text : null} live />;
}

/** A request that is refused as it is, with words in it, is taken to be about the words: nothing else in it is typed. */
function reportFailureText(request: SafetyRequest, error: unknown): string {
  if (!(error instanceof ApiError)) return wordsTooLong(request) ? REPORT_WORDS_LONG_TEXT : errorText("internal");
  const aboutWords = refusedAsItIs(request, error) && request.kind === "report" && request.report.text !== undefined;
  return aboutWords ? REPORT_WORDS_REFUSED_TEXT : errorText(error.code);
}

/** Says whether these controls are still on screen for `accountId`, so that they can say what became of a request. */
function useShownFor(accountId: AccountId): (asked: AccountId) => boolean {
  const mounted = useRef(true);
  const shown = useRef(accountId);
  shown.current = accountId;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return (asked) => mounted.current && shown.current === asked;
}

/** Report and block, offered on a profile, a chat and a call. */
export function SafetyPanel({
  api,
  target,
  onBlocked,
  onBlockStart,
  onBlockFailed,
  blockPeer,
  name = null,
  outbox = null,
  blockFailureSeen,
  blockReady,
  place,
  onOpenChange,
  onBlockQuestionChange,
  openOnly = false,
  losesChat = false,
  now = elapsed,
}: {
  api: ApiClient;
  target: SafetyTarget;
  onBlocked: () => void;
  /** On a call: ends it and stops capture immediately (see `runBlock`). */
  onBlockStart?: () => void;
  /** The block request failed after `onBlockStart` already ended the call (this panel may be gone): say so. */
  onBlockFailed?: () => void;
  /** The call controller's Block (call stops first, then the one request). When given, Block goes through it only. */
  blockPeer?: BlockPeer;
  /** The person's handle, for the notice of a request that fails after this screen is gone. */
  name?: string | null;
  /** The session's box for such requests (F-T-033-541). */
  outbox?: SafetyOutbox | null;
  /** Given where the caller itself decides whether a failed Block is seen (a call, whose screen changes as it stops). */
  blockFailureSeen?: () => boolean;
  /** While this says no, "Block" does nothing: a panel that came under the finger. */
  blockReady?: (() => boolean) & { pressIn?: () => void; pressOut?: () => void };
  /** Given where a "Close" around the panel gives words up: only those typed or shown here (F-T-053-41). */
  place?: string;
  /** Told whether the report form is open. */
  onOpenChange?: (open: boolean) => void;
  /** Told whether "Block …?" is up. */
  onBlockQuestionChange?: (up: boolean) => void;
  /** Shows the report form open without a "Report" toggle button; "Block" stays offered. */
  openOnly?: boolean;
  losesChat?: boolean;
  /** Monotonic clock for double-tap guards. */
  now?: () => number;
}) {
  const look = useText();
  const inCall = target.context === "call" || onBlockStart !== undefined || blockFailureSeen !== undefined;
  const [open, setOpen] = useState(false);
  const [confirmingBlock, setConfirmingBlock] = useState(false);
  const showingBlockConfirmation = useRef(confirmingBlock);
  showingBlockConfirmation.current = confirmingBlock;
  // In braces, as below.
  useEffect(() => {
    onBlockQuestionChange?.(confirmingBlock);
  }, [confirmingBlock]);
  const blockSending = useRef(false);
  const blockCame = useRef(Number.NEGATIVE_INFINITY);
  const confirmGuard = useTapGuard(now, blockCame, CALL_TAP_GUARD_MS);
  const [sentSnapshot, setSentSnapshot] = useState<string | null>(null);
  const isOpen = openOnly || open;
  const formOpenedAt = useRef(isOpen ? now() : Number.NEGATIVE_INFINITY);
  const wasOpen = useRef(isOpen);
  if (isOpen && !wasOpen.current) formOpenedAt.current = now();
  wasOpen.current = isOpen;
  const formGuard = useTapGuard(now, formOpenedAt, CALL_TAP_GUARD_MS);
  const [category, setCategory] = useState<ReportCategory | null>(null);
  const [lines, setLines] = useState<Lines>(NO_LINES);
  // In braces: React would call whatever an effect returns, and `onOpenChange` may return anything.
  useEffect(() => {
    onOpenChange?.(isOpen);
  }, [isOpen, onOpenChange]);

  const shownFor = useShownFor(target.accountId);
  const onBlockedRef = useRef(onBlocked);
  onBlockedRef.current = onBlocked;
  /** The lines as they are now, for answers that arrive between two renders. */
  const latest = useRef(lines);
  const put = (kind: SafetyRequest["kind"], line: Line) => {
    latest.current = { ...latest.current, [kind]: line };
    setLines(latest.current);
  };
  /** A block and a report each have their own line, so that neither takes the other's place (F-T-033-561). */
  const covered = useContext(CoveredContext);
  const isCovered = covered();
  const wasCovered = useRef(isCovered);
  if (wasCovered.current && !isCovered) {
    blockCame.current = now();
    formOpenedAt.current = now();
  }
  wasCovered.current = isCovered;
  const nameRef = useRef(name);
  nameRef.current = name;
  const categoryRef = useRef(category);
  categoryRef.current = category;
  const formKey = `${target.context} ${target.messageId}`;
  const formKeyRef = useRef(formKey);
  formKeyRef.current = formKey;
  const pendingReportKey = useRef<string | null>(null);
  const reportFormKey = (request: SafetyRequest) =>
    request.kind === "report" ? `${request.report.context} ${request.report.messageId}` : "";
  const reportOnWay = useSyncExternalStore(outbox?.subscribe ?? neverChanges, outbox?.getReportOnWay ?? noneOnWay);
  const messageReported = useSyncExternalStore(
    outbox?.subscribe ?? neverChanges,
    () => (target.messageId === undefined ? false : (outbox?.messageReported(target.messageId) ?? false)),
  );
  const say = (request: SafetyRequest, text: string, failure = false) => {
    const changed = latest.current[request.kind].text !== text;
    put(request.kind, { text, failed: failure ? keyOf(request) : null });
    // Only the place in front speaks (F-T-033-721).
    const aloud = Platform.OS === "ios" && !covered() && shownFor(personOf(request));
    // A warning interrupts, except another warning; anything else waits its turn (722).
    const queue = !failure || latest.current[request.kind === "block" ? "report" : "block"].failed !== null;
    if (changed && aloud) AccessibilityInfo.announceForAccessibilityWithOptions(text, { queue });
  };
  useEffect(
    () =>
      outbox?.onSent((request, unseen) => {
        if (latest.current[request.kind].failed === keyOf(request)) {
          // It has worked since: the old failure is not true any more. A Block says so (D-449), except on an ended call (D-473).
          if (request.kind === "block" && blockFailureSeen === undefined) say(request, BLOCKED_TEXT);
          else if (request.kind === "block") put(request.kind, NO_LINE);
          else if (reportFormKey(request) === formKeyRef.current) {
            if (covered()) quietLateThanks(request);
            else if (outbox.claimThanks()) lateThanks(request);
          }
        } else if (
          unseen &&
          request.kind === "report" &&
          openNow.current &&
          shownFor(personOf(request)) &&
          reportFormKey(request) === formKeyRef.current
        ) {
          // Only the form for the same message and place shows late thanks (579).
          const sameReport = request.report.text === undefined
            ? !showingBlockConfirmation.current && pendingReportKey.current === keyOf(request)
            : latestWords.current.trim() === request.report.text;
          if (sameReport) {
            if (covered()) quietLateThanks(request);
            else if (outbox.claimThanks()) lateThanks(request);
          }
        }
        // A success nobody else acts on does here what a successful Block does here.
        if (unseen && request.kind === "block" && shownFor(request.accountId)) onBlockedRef.current();
      }),
    [outbox], // `shownFor` and the refs read what is shown at the time
  );

  const screen = target.context;
  // This screen goes away, whoever took it away: what it was saying goes to the box (D-360).
  useEffect(() => () => outbox?.gone(screen), [outbox, screen]);

  /** A request failed: this panel says it while it can, else the session's box does. A call holds its own Block. */
  const unread = (request: SafetyRequest, since: number) => {
    if (request.kind === "block" && blockFailureSeen?.() === true) return;
    if (shownFor(personOf(request))) outbox?.show(request, nameRef.current, since, screen);
    else outbox?.keep(request, nameRef.current, since);
  };

  /**
   * A success is acted on here only while the person it is about is shown (F-T-033-586). Otherwise whoever shows them
   * now is told. A Block from a call (`blockFailureSeen`) has nothing to leave.
   */
  const succeeded = (request: SafetyRequest, done: string, after?: (thank: boolean) => void, onlyIfSameForm = false, thank = true) => {
    const seen = shownFor(personOf(request));
    outbox?.sent(request, thank && !seen && (request.kind === "report" || blockFailureSeen === undefined));
    if (thank && !onlyIfSameForm) say(request, done);
    if (seen) after?.(thank);
  };

  /** The server's own `block.applied` came first: the Block worked, whatever its answer says (F-T-033-622). */
  const applied = (request: SafetyRequest, since: number) => outbox?.deliveredAfter(keyOf(request), since) === true;

  /** A new attempt empties the line of its own kind, so that the same words are news again (F-T-033-702). */
  const attempting = (kind: SafetyRequest["kind"]) => put(kind, NO_LINE);

  const run = async (request: SafetyRequest, action: () => Promise<void>, done: string, after?: (thank: boolean) => void, silentUnlessSameForm = false) => {
    attempting(request.kind);
    const since = outbox?.started(request) ?? 0;
    if (request.kind === "report") pendingReportKey.current = keyOf(request);
    let thank = true;
    try {
      await action();
    } catch (error) {
      if (!applied(request, since)) {
        outbox?.failed(request, error);
        say(request, request.kind === "block" ? blockFailureText(error) : reportFailureText(request, error), true);
        unread(request, since);
        return;
      }
      // The earlier report receipt already owns its thanks, including when this panel has gone.
      thank = request.kind === "block";
    } finally {
      if (request.kind === "report") pendingReportKey.current = null;
      outbox?.settled(since);
    }
    succeeded(request, done, after, silentUnlessSameForm, thank);
  };

  const blockThroughController = async (block: BlockPeer) => {
    const request = { kind: "block", accountId: target.accountId } as const;
    attempting("block");
    const since = outbox?.started(request) ?? 0;
    if ((await block(request.accountId)) === "failed" && !applied(request, since)) {
      onBlockFailed?.();
      say(request, BLOCK_FAILED_TEXT, true);
      unread(request, since);
      return;
    }
    succeeded(request, BLOCKED_TEXT, onBlocked);
  };

  // The words are kept with the session, keyed by person, place, and message (T-053 S9, F-T-048-579).
  const draftScope = `${target.context}\0${target.messageId ?? ""}`;
  const kept = useSyncExternalStore(outbox?.subscribe ?? neverChanges, () => outbox?.draftFor(target.accountId, draftScope) ?? "");
  const [own, setOwn] = useState("");
  const words = outbox === null ? own : kept;
  const setWords = (next: string) => (outbox === null ? setOwn(next) : outbox.setDraftFor(target.accountId, draftScope, next));
  // The open form shows the words, and what is typed in it is drawn at once.
  if (isOpen && place !== undefined) outbox?.draftShownAt(target.accountId, place, draftScope);
  const formToken = useRef({});
  useEffect(() => {
    if (!isOpen || outbox === null) return;
    const token = formToken.current;
    outbox.setFormOpen(token, true);
    if (target.messageId !== undefined) outbox.setOpenMessageForm(target.accountId, target.messageId);
    return () => {
      outbox.setFormOpen(token, false);
      if (target.messageId !== undefined) outbox.setOpenMessageForm(target.accountId, null);
    };
  }, [isOpen, target.accountId, target.messageId, outbox]);
  const latestWords = useRef(words);
  latestWords.current = words;
  const openNow = useRef(isOpen);
  openNow.current = isOpen;

  /** What the form has chosen now: its thanks closes it only if that is still what was sent (F-T-033-862). */
  const chosen = useRef("");
  chosen.current = `${category} ${target.messageId}`;
  const lastSent = useRef("");

  /** An answer that comes after the failure was said: thanks, and the form goes if nothing was changed since. */
  const closeAfterLateThanks = (request: SafetyRequest) => {
    const formScope = request.kind === "report" ? `${request.report.context}\0${request.report.messageId ?? ""}` : draftScope;
    const cleared = outbox?.draftFor(personOf(request), formScope) === "" || outbox === null;
    if (request.kind === "report") {
      const afterWords = cleared ? "" : (request.report.text ?? "");
      setSentSnapshot(`${request.report.category} ${request.report.messageId} ${afterWords}`);
    }
    if (chosen.current === lastSent.current && formKeyRef.current === reportFormKey(request) && cleared) setOpen(false);
  };
  const quietLateThanks = (request: SafetyRequest) => {
    put(request.kind, NO_LINE);
    closeAfterLateThanks(request);
  };
  const lateThanks = (request: SafetyRequest) => {
    say(request, REPORT_THANKS_TEXT);
    closeAfterLateThanks(request);
  };

  const currentSnapshot = `${category} ${target.messageId} ${words.trim()}`;
  const alreadySent = sentSnapshot !== null && sentSnapshot === currentSnapshot;

  const submitReport = () => {
    if (isOpen && !formGuard()) return Promise.resolve();
    const sentFormKey = formKeyRef.current;
    const tapped = chosen.current;
    lastSent.current = tapped;
    const text = words.trim();
    if (category === null || alreadySent || outbox?.reportUnderWay(true) === false) return Promise.resolve();
    const sentCategory = category;
    const sentMessageId = target.messageId;
    const report = {
      targetAccountId: target.accountId,
      context: target.context,
      category: sentCategory,
      ...(text === "" ? {} : { text }),
      ...(sentMessageId === undefined ? {} : { messageId: sentMessageId }),
      ...(target.callId === undefined ? {} : { callId: target.callId }),
    };
    const request: SafetyRequest = { kind: "report", report };
    const finish = (thank: boolean) => {
      // Bound to message and place (579), not to reason (626 / F-T-033-862).
      if (formKeyRef.current !== sentFormKey) return;
      if (thank) say(request, REPORT_THANKS_TEXT);
      const nowWords = (outbox === null ? latestWords.current : outbox.draftFor(target.accountId, draftScope)).trim();
      if (nowWords !== "" && nowWords !== text) {
        setSentSnapshot(`${sentCategory} ${sentMessageId} ${text}`);
        return;
      }
      // Remember the state AFTER the success (empty words), so Send stays off until edited (578b).
      setSentSnapshot(`${sentCategory} ${sentMessageId} `);
      setOwn("");
      // Leave the form open if the user picked another reason while sending (F-T-033-862 / 626).
      if (categoryRef.current === sentCategory) setOpen(false);
    };
    return run(request, () => api.report(report), REPORT_THANKS_TEXT, finish, true).finally(() => outbox?.reportUnderWay(false));
  };

  const performBlock = () => {
    if (blockPeer !== undefined) return void blockThroughController(blockPeer);
    void run(
      { kind: "block", accountId: target.accountId },
      () => runBlock({ ...(onBlockStart === undefined ? {} : { onBlockStart }), block: () => api.block({ accountId: target.accountId }).catch((failure: unknown) => {
          onBlockFailed?.();
          throw failure;
        }), onBlocked: () => undefined }),
      onBlockStart === undefined ? BLOCKED_TEXT : "Blocked. The call was ended.",
      onBlocked,
    );
  };

  if (confirmingBlock) {
    return (
      <View style={{ gap: 8 }}>
        <BlockBack onKeep={() => setConfirmingBlock(false)} losesChat={losesChat} reportFirst={target.messageId === undefined || (outbox === null ? !alreadySent : !messageReported)} />
        <Text accessibilityRole="header" style={look.strong}>{name === null ? "Block this person?" : `Block ${name}?`}</Text>
        <Button label="Go back" kind="link" onPress={() => setConfirmingBlock(false)} />
        <Button
          label="Block"
          kind="danger"
          onPressIn={confirmGuard.pressIn}
          onPressOut={confirmGuard.pressOut}
          {...(confirmGuard.touchStart === undefined ? {} : { onTouchStart: confirmGuard.touchStart })}
          {...(confirmGuard.touchEnd === undefined ? {} : { onTouchEnd: confirmGuard.touchEnd })}
          {...(confirmGuard.touchCancel === undefined ? {} : { onTouchCancel: confirmGuard.touchCancel })}
          onPress={() => {
            if (!confirmGuard() || blockSending.current) return;
            blockSending.current = true;
            setConfirmingBlock(false);
            performBlock();
          }}
        />
      </View>
    );
  }

  return (
    <View style={{ gap: 8 }}>
      <Row>
        {openOnly ? null : <Button label="Report" kind="link" onPress={() => setOpen(!open)} />}
        <Button
          label="Block"
          kind="link"
          onPressIn={isOpen && !inCall ? () => {
            blockReady?.pressIn?.();
            formGuard.pressIn();
          } : blockReady?.pressIn}
          onPressOut={isOpen && !inCall ? () => {
            blockReady?.pressOut?.();
            formGuard.pressOut();
          } : blockReady?.pressOut}
          {...(isOpen && !inCall && formGuard.touchStart !== undefined ? { onTouchStart: formGuard.touchStart } : {})}
          {...(isOpen && !inCall && formGuard.touchEnd !== undefined ? { onTouchEnd: formGuard.touchEnd } : {})}
          {...(isOpen && !inCall && formGuard.touchCancel !== undefined ? { onTouchCancel: formGuard.touchCancel } : {})}
          onPress={() => {
            if (blockReady?.() === false) return;
            if (isOpen && !inCall && !formGuard()) return;
            if (inCall) return performBlock();
            blockSending.current = false;
            blockCame.current = now();
            setConfirmingBlock(true);
          }}
        />
      </Row>
      {isOpen ? (
        <View style={{ gap: 8 }}>
          <Text style={look.body}>What is the problem?</Text>
          <Row>
            {CATEGORIES.map((item) => (
              <Chip key={item.value} label={item.label} selected={category === item.value} onPress={() => setCategory(item.value)} />
            ))}
          </Row>
          <ReportWords value={words} onChange={setWords} />
          <Button
            label={reportOnWay ? "Sending…" : "Send report"}
            busy={reportOnWay}
            disabled={reportOnWay || category === null || alreadySent}
            onPressIn={formGuard.pressIn}
            onPressOut={formGuard.pressOut}
            {...(formGuard.touchStart === undefined ? {} : { onTouchStart: formGuard.touchStart })}
            {...(formGuard.touchEnd === undefined ? {} : { onTouchEnd: formGuard.touchEnd })}
            {...(formGuard.touchCancel === undefined ? {} : { onTouchCancel: formGuard.touchCancel })}
            onPress={() => void submitReport()}
          />
        </View>
      ) : null}
      <Notice text={lines.block.text} live />
      <Notice text={lines.report.text} live />
    </View>
  );
}
