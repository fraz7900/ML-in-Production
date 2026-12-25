import type { AccountId, CallId, MessageId, ReportCategory, ReportContext } from "@yaarian/shared";
import { useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, Platform, ScrollView, Text, View } from "react-native";

import { ApiError } from "../api/errors";
import { errorText } from "../viewmodel/errorText";
import type { ApiClient } from "../api/client";
import { BLOCK_FAILED_TEXT, BLOCKED_TEXT, blockFailureText, runBlock } from "../viewmodel/block";
import { keyOf, personOf, type BlockPeer, type SafetyOutbox, type SafetyRequest } from "../viewmodel/safetyOutbox";
import { Button, Chip, Notice, Row } from "./kit";
import { ReportWords } from "./ReportWords";
import { CoveredContext } from "./Underneath";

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

/** A request that is refused as it is, with words in it, is taken to be about the words: nothing else in it is typed. */
function reportFailureText(request: SafetyRequest, error: unknown): string {
  if (!(error instanceof ApiError)) return errorText("internal");
  const refused = error.code === "invalid_request" || error.code === "bad_request";
  return refused && request.kind === "report" && request.report.text !== undefined ? REPORT_WORDS_REFUSED_TEXT : errorText(error.code);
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
  scrolls = false,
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
  blockReady?: () => boolean;
  /** Where the screen around it does not scroll (a friend's call). */
  scrolls?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<ReportCategory | null>(null);
  const [lines, setLines] = useState<Lines>(NO_LINES);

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
  const reportOnWay = useSyncExternalStore(outbox?.subscribe ?? neverChanges, outbox?.getReportOnWay ?? noneOnWay);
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
          else put(request.kind, NO_LINE);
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
    if (shownFor(personOf(request))) outbox?.show(request, name, since, screen);
    else outbox?.keep(request, name, since);
  };

  /**
   * A success is acted on here only while the person it is about is shown (F-T-033-586). Otherwise whoever shows them
   * now is told; a call (`blockFailureSeen`) has nothing to leave.
   */
  const succeeded = (request: SafetyRequest, done: string, after?: () => void) => {
    const seen = shownFor(personOf(request));
    outbox?.sent(request, !seen && blockFailureSeen === undefined);
    say(request, done);
    if (seen) after?.();
  };

  /** The server's own `block.applied` came first: the Block worked, whatever its answer says (F-T-033-622). */
  const applied = (request: SafetyRequest, since: number) => outbox?.deliveredAfter(keyOf(request), since) === true;

  /** A new attempt empties the line of its own kind, so that the same words are news again (F-T-033-702). */
  const attempting = (kind: SafetyRequest["kind"]) => put(kind, NO_LINE);

  const run = async (request: SafetyRequest, action: () => Promise<void>, done: string, after?: () => void) => {
    attempting(request.kind);
    const since = outbox?.started(request) ?? 0;
    try {
      await action();
    } catch (error) {
      if (!applied(request, since)) {
        say(request, request.kind === "block" ? blockFailureText(error) : reportFailureText(request, error), true);
        unread(request, since);
        return;
      }
    }
    succeeded(request, done, after);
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

  // The words are kept with the session, so that a ring that replaces the call's screen loses none (T-053 S9).
  const kept = useSyncExternalStore(outbox?.subscribe ?? neverChanges, () => outbox?.draft(target.accountId) ?? "");
  const [own, setOwn] = useState("");
  const words = outbox === null ? own : kept;
  const setWords = (next: string) => (outbox === null ? setOwn(next) : outbox.setDraft(target.accountId, next));
  const latestWords = useRef(words);
  latestWords.current = words;

  /** What the form has chosen now: its thanks closes it only if that is still what was sent (F-T-033-862). */
  const chosen = useRef("");
  chosen.current = `${category} ${target.messageId}`;

  const submitReport = () => {
    const tapped = chosen.current;
    const text = words.trim();
    const close = () => {
      // Words typed since the tap stay, and the form with them.
      const now = (outbox === null ? latestWords.current : outbox.draft(target.accountId)).trim();
      if (chosen.current !== tapped || (now !== "" && now !== text)) return;
      setOwn("");
      setOpen(false);
    };
    if (category === null || outbox?.reportUnderWay(true) === false) return Promise.resolve();
    const report = {
      targetAccountId: target.accountId,
      context: target.context,
      category,
      ...(text === "" ? {} : { text }),
      ...(target.messageId === undefined ? {} : { messageId: target.messageId }),
      ...(target.callId === undefined ? {} : { callId: target.callId }),
    };
    return run({ kind: "report", report }, () => api.report(report), "Thanks, we received your report.", close).finally(() => outbox?.reportUnderWay(false));
  };

  const body = (
    <>
      <Row>
        <Button label="Report" kind="secondary" onPress={() => setOpen(!open)} />
        <Button
          label="Block"
          kind="danger"
          onPress={() => {
            if (blockReady?.() === false) return;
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
          }}
        />
      </Row>
      {open ? (
        <View style={{ gap: 8 }}>
          <Text>What is the problem?</Text>
          <Row>
            {CATEGORIES.map((item) => (
              <Chip key={item.value} label={item.label} selected={category === item.value} onPress={() => setCategory(item.value)} />
            ))}
          </Row>
          <ReportWords value={words} onChange={setWords} />
          <Button label={reportOnWay ? "Sending…" : "Send report"} busy={reportOnWay} disabled={reportOnWay || category === null} onPress={() => void submitReport()} />
        </View>
      ) : null}
      <Notice text={lines.block.text} live />
      <Notice text={lines.report.text} live />
    </>
  );
  return scrolls ? (
    <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
      {body}
    </ScrollView>
  ) : (
    <View style={{ gap: 8 }}>{body}</View>
  );
}
