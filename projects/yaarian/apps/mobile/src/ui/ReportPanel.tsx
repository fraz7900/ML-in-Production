import type { AccountId, CallId, MessageId, ReportCategory, ReportContext } from "@yaarian/shared";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";

import { ApiError } from "../api/errors";
import { errorText } from "../viewmodel/errorText";
import type { ApiClient } from "../api/client";
import { BLOCK_FAILED_TEXT, runBlock } from "../viewmodel/block";
import { personOf, type BlockPeer, type SafetyOutbox, type SafetyRequest } from "../viewmodel/safetyOutbox";
import { Button, Chip, Notice, Row } from "./kit";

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
}) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<ReportCategory | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const shownFor = useShownFor(target.accountId);
  const onBlockedRef = useRef(onBlocked);
  onBlockedRef.current = onBlocked;
  // A block sent again from the box does here what a successful Block does here.
  useEffect(
    () => outbox?.onRetriedBlock((accountId) => (accountId === target.accountId ? onBlockedRef.current() : undefined)),
    [outbox, target.accountId],
  );

  /** A request that failed where this panel can no longer say so goes to the session's box. */
  const keepUnseen = (request: SafetyRequest, seen = shownFor(personOf(request))) => {
    if (!seen) outbox?.keep(request, name);
  };

  const run = async (request: SafetyRequest, action: () => Promise<void>, done: string, after?: () => void) => {
    try {
      await action();
      outbox?.sent(request);
      setNotice(done);
      after?.();
    } catch (error) {
      setNotice(error instanceof ApiError ? errorText(error.code) : errorText("internal"));
      keepUnseen(request, request.kind === "block" ? blockFailureSeen?.() : undefined);
    }
  };

  const blockThroughController = async (block: BlockPeer) => {
    const request = { kind: "block", accountId: target.accountId } as const;
    if ((await block(request.accountId)) === "failed") {
      onBlockFailed?.();
      setNotice(BLOCK_FAILED_TEXT);
      keepUnseen(request, blockFailureSeen?.());
      return;
    }
    outbox?.sent(request);
    setNotice("Blocked.");
    onBlocked();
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
                }), onBlocked }),
              onBlockStart === undefined ? "Blocked." : "Blocked. The call was ended.",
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
      <Notice text={notice} />
    </View>
  );
}
