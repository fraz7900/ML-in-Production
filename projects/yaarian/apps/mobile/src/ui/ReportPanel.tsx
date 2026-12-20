import type { AccountId, CallId, MessageId, ReportCategory, ReportContext } from "@yaarian/shared";
import { useState } from "react";
import { Text, View } from "react-native";

import { ApiError } from "../api/errors";
import { errorText } from "../viewmodel/errorText";
import type { ApiClient } from "../api/client";
import { runBlock } from "../viewmodel/block";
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

const BLOCK_FAILED_TEXT = "Couldn't block this person. Please try again.";

export interface SafetyTarget {
  accountId: AccountId;
  context: ReportContext;
  messageId?: MessageId;
  callId?: CallId;
}

/** Report and block, offered on a profile, a chat and a call. */
export function SafetyPanel({
  api,
  target,
  onBlocked,
  onBlockStart,
  onBlockFailed,
  blockPeer,
}: {
  api: ApiClient;
  target: SafetyTarget;
  onBlocked: () => void;
  /** On a call: ends it and stops capture immediately (see `runBlock`). */
  onBlockStart?: () => void;
  /** The block request failed after `onBlockStart` already ended the call (this panel may be gone): say so. */
  onBlockFailed?: () => void;
  /** The call controller's Block (call stops first, then the one request). When given, Block goes through it only. */
  blockPeer?: (accountId: AccountId) => Promise<"ok" | "failed">;
}) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<ReportCategory | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const run = async (action: () => Promise<void>, done: string, after?: () => void) => {
    try {
      await action();
      setNotice(done);
      after?.();
    } catch (error) {
      setNotice(error instanceof ApiError ? errorText(error.code) : errorText("internal"));
    }
  };

  const blockThroughController = async (block: NonNullable<typeof blockPeer>) => {
    if ((await block(target.accountId)) === "failed") {
      onBlockFailed?.();
      setNotice(BLOCK_FAILED_TEXT);
      return;
    }
    setNotice("Blocked.");
    onBlocked();
  };

  const submitReport = () =>
    category === null
      ? Promise.resolve()
      : run(
          () =>
            api.report({
              targetAccountId: target.accountId,
              context: target.context,
              category,
              ...(target.messageId === undefined ? {} : { messageId: target.messageId }),
              ...(target.callId === undefined ? {} : { callId: target.callId }),
            }),
          "Thanks, we received your report.",
          () => setOpen(false),
        );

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
