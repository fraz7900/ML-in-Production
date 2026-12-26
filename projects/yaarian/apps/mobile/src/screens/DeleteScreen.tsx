import { useEffect, useRef, useState } from "react";

import type { CallController } from "../calls/CallController";
import type { AuthView } from "../session/authController";
import { Button, Notice, Screen } from "../ui/kit";
import { CONTACT_ADDRESS, contactLine } from "../viewmodel/contact";
import { useBackButton } from "../ui/useBackButton";
import { elapsed, useTapGuard } from "../ui/tapGuard";
import { CALL_TAP_GUARD_MS } from "../ui/useCallArrival";
import { useSpoken } from "../ui/useSpoken";
import { overlayShown } from "../viewmodel/callUi";
import { DELETE_FOR_GOOD, DELETE_SENTENCES, DELETE_TITLE, DELETE_UNKNOWN_TEXT, DELETING_TEXT, KEEP_ACCOUNT, NOT_NOW_INSTEAD } from "../viewmodel/deletionTexts";

export interface DeleteScreenProps {
  /** The session's calls; null where there are none. */
  calls: Pick<CallController, "snapshot" | "subscribe"> | null;
  deletion: AuthView["deletion"];
  onKeep: () => void;
  onDelete: () => void;
  /** A call's screen comes up, or is up already, before the request is out: it is seen and wins. */
  onCall?: () => void;
  /** Suspended or banned: a new code would not let this phone back in, so none is mentioned (F-T-052-121). */
  barred?: boolean;
  now?: () => number;
}

/** "Delete your account?" (T-052 E9): guarded like the sign-out question. Once the request is out it only waits. */
export function DeleteScreen({ calls, deletion, onKeep, onDelete, onCall = onKeep, barred = false, now = elapsed }: DeleteScreenProps) {
  const came = useRef(now());
  const sentences = barred ? DELETE_SENTENCES.slice(0, -1) : DELETE_SENTENCES; // the last one is about the code
  // Android reads words that come into a live line that was there before (F-T-053-151), so they come after the screen.
  const [shown, setShown] = useState(false);
  useEffect(() => setShown(true), []);
  const sending = deletion === "sending";
  const status = sending ? DELETING_TEXT : deletion === "unknown" ? DELETE_UNKNOWN_TEXT : null;
  const latest = useRef({ sending, onKeep, onCall });
  latest.current = { sending, onKeep, onCall };
  useSpoken(sentences.join("\n"), 0); // once for each coming of the screen, not again when a sentence goes (F-T-052-134)
  useSpoken(status);
  useBackButton(() => {
    if (!latest.current.sending) latest.current.onKeep();
  });
  useEffect(() => {
    if (calls === null) return undefined;
    const wins = () => {
      if (!latest.current.sending) latest.current.onCall();
    };
    let up = overlayShown(calls.snapshot());
    if (up) wins();
    return calls.subscribe(() => {
      const next = overlayShown(calls.snapshot());
      if (next && !up) wins();
      up = next;
    });
  }, [calls, sending]); // also when a request has ended: a call that is up then wins, whoever sent it (F-T-052-141)
  // No second tap of a double tap deletes.
  const guard = useTapGuard(now, came, CALL_TAP_GUARD_MS);
  const remove = () => {
    if (guard()) onDelete();
  };

  return (
    <Screen title={DELETE_TITLE}>
      {sentences.map((sentence) => (
        <Notice key={sentence} text={shown ? sentence : null} live />
      ))}
      <Notice text={shown ? status : null} tone={sending ? "info" : "error"} live />
      <Button label={deletion === "unknown" ? NOT_NOW_INSTEAD : KEEP_ACCOUNT} kind="secondary" onPress={onKeep} disabled={sending} />
      <Button
        label={DELETE_FOR_GOOD}
        kind="danger"
        onPress={remove}
        onPressIn={guard.pressIn}
        onPressOut={guard.pressOut}
        {...(guard.touchStart === undefined ? {} : { onTouchStart: guard.touchStart })}
        {...(guard.touchEnd === undefined ? {} : { onTouchEnd: guard.touchEnd })}
        {...(guard.touchCancel === undefined ? {} : { onTouchCancel: guard.touchCancel })}
        disabled={sending}
        busy={sending}
      />
      <Notice text={contactLine(CONTACT_ADDRESS)} selectable />
    </Screen>
  );
}
