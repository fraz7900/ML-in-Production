import type { AccountId, CallId, MessageId, ReportCategory, ReportContext } from "@yaarian/shared";
import { useContext, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Platform, Text, View } from "react-native";

import { ApiError } from "../api/errors";
import { errorText } from "../viewmodel/errorText";
import type { ApiClient } from "../api/client";
import { BLOCK_FAILED_TEXT, runBlock } from "../viewmodel/block";
import { keyOf, personOf, type BlockPeer, type SafetyOutbox, type SafetyRequest } from "../viewmodel/safetyOutbox";
import { Button, Chip, Notice, Row } from "./kit";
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
  shownOnCall,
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
  /** On a call: whether the ended call is saying the failed Block now. */
  shownOnCall?: () => boolean;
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
  const say = (request: SafetyRequest, text: string, failure = false) => {
    const changed = latest.current[request.kind].text !== text;
    put(request.kind, { text, failed: failure ? keyOf(request) : null });
    // Only the place in front speaks (F-T-033-721). A failed Block on a call took its panel away: the ended call shows
    // it, and it is announced by hand on both platforms (725).
    const aloud =
      failure && request.kind === "block" && shownOnCall !== undefined
        ? shownOnCall()
        : Platform.OS === "ios" && !covered() && shownFor(personOf(request));
    // A warning interrupts, except another warning; anything else waits its turn (722).
    const queue = !failure || latest.current[request.kind === "block" ? "report" : "block"].failed !== null;
    if (changed && aloud) AccessibilityInfo.announceForAccessibilityWithOptions(text, { queue });
  };
  useEffect(
    () =>
      outbox?.onSent((request, unseen) => {
        if (latest.current[request.kind].failed === keyOf(request)) {
          put(request.kind, NO_LINE); // it has worked since: the old failure is not true any more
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
    // Another report's failure keeps its line, and the form stays: that one is still unsent (F-T-033-723).
    const unsent = latest.current[request.kind].failed;
    if (unsent !== null && unsent !== keyOf(request)) return;
    say(request, done);
    if (seen) after?.();
  };

  /** The server's own `block.applied` came first: the Block worked, whatever its answer says (F-T-033-622). */
  const applied = (request: SafetyRequest, since: number) => outbox?.deliveredAfter(keyOf(request), since) === true;

  const reportAttempts = useRef(0);
  /** A new attempt empties the line of its own kind, so that the same words are news again (F-T-033-702). */
  const attempting = (kind: SafetyRequest["kind"]) => put(kind, NO_LINE);

  const run = async (request: SafetyRequest, action: () => Promise<void>, done: string, after?: () => void) => {
    const attempt = request.kind === "report" ? ++reportAttempts.current : 0;
    attempting(request.kind);
    const since = outbox?.started(request) ?? 0;
    try {
      await action();
    } catch (error) {
      const accepted = applied(request, since);
      // A refused report that an equal one got through since is no new success: nothing is announced to the box, which
      // may hold a newer failure (F-T-033-601). The person still hears that it arrived, unless a newer report is under
      // way or the line says a failure: an unsent report must never look sent (F-T-033-701).
      if (accepted && request.kind === "report") {
        if (attempt === reportAttempts.current && latest.current.report.text === null) {
          say(request, done);
          if (shownFor(personOf(request))) after?.();
        }
        return;
      }
      if (!accepted) {
        say(request, error instanceof ApiError ? errorText(error.code) : errorText("internal"), true);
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
    succeeded(request, "Blocked.", onBlocked);
  };

  const submitReport = () => {
    if (category === null) return Promise.resolve();
    const report = {
      targetAccountId: target.accountId,
      context: target.context,
      category,
      ...(target.messageId === undefined ? {} : { messageId: target.messageId }),
      ...(target.callId === undefined ? {} : { callId: target.callId }),
    };
    return run({ kind: "report", report }, () => api.report(report), "Thanks, we received your report.", () => setOpen(false));
  };

  return (
    <View style={{ gap: 8 }}>
      <Row>
        <Button label="Report" kind="secondary" onPress={() => setOpen(!open)} />
        <Button
          label="Block"
          kind="danger"
          onPress={() =>
            blockPeer !== undefined
              ? void blockThroughController(blockPeer)
              : void run(
              { kind: "block", accountId: target.accountId },
              () => runBlock({ ...(onBlockStart === undefined ? {} : { onBlockStart }), block: () => api.block({ accountId: target.accountId }).catch((failure: unknown) => {
                  onBlockFailed?.();
                  throw failure;
                }), onBlocked: () => undefined }),
              onBlockStart === undefined ? "Blocked." : "Blocked. The call was ended.",
              onBlocked,
            )
          }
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
          <Button label="Send report" disabled={category === null} onPress={() => void submitReport()} />
        </View>
      ) : null}
      {/* A call's failed Block is announced by hand: a live region would have Android read it twice (725). */}
      <Notice text={lines.block.text} live={shownOnCall === undefined || lines.block.failed === null} />
      <Notice text={lines.report.text} live />
    </View>
  );
}
