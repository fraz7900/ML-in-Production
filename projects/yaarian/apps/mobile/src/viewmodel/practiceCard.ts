/**
 * What the card of the person who is asked shows, and what its taps do (T-041 S7 P9a). It reads only the snapshot and the
 * door of the runtime. Each tap names the request it was drawn for; both answers do nothing in the first second of a card,
 * also when it comes back after a call, so that a tap meant for what lay there before is no yes.
 */
import type { TalkRequest } from "@yaarian/shared";

import type { AnswerDoor } from "../practice/meeting";
import type { AnswerSnapshot } from "../practice/AnswerRuntime";
import { cardSpoken, cardTitle, connectingToText, moreText, promptSentence, saidText, IN_A_CALL_TEXT, SOMEONE } from "./practiceTexts";

export const CARD_GUARD_MS = 1_000;

/** `spoken`: to be said aloud once, null for everything that was said before. */
export type CardView = { spoken: string | null } & (
  | { kind: "none" }
  | { kind: "card"; requestId: string; title: string; sentence: string; inCall: string | null; more: string | null }
  | { kind: "text"; requestId: string; text: string }
  | { kind: "connecting"; title: string }
);

type Drawn = CardView extends infer V ? (V extends CardView ? Omit<V, "spoken"> : never) : never;

function draw(snapshot: AnswerSnapshot): Drawn {
  const name = snapshot.name ?? SOMEONE;
  if (snapshot.connecting) return { kind: "connecting", title: connectingToText(name) };
  if (snapshot.text !== null) return { kind: "text", requestId: snapshot.answering!, text: saidText(snapshot.text) };
  const { card, inCall, more } = snapshot;
  if (card === null) return { kind: "none" };
  return {
    kind: "card", requestId: card.id, title: cardTitle(name), sentence: promptSentence(card.promptId, card.language),
    inCall: inCall ? IN_A_CALL_TEXT : null, more: more > 0 ? moreText(more) : null,
  };
}

export interface PracticeCardModel {
  get(): CardView;
  subscribe(listener: () => void): () => void;
  /** Follows the runtime until the returned function is called. */
  start(): () => void;
  yes(requestId: string): void;
  notNow(requestId: string): void;
  /** The request to report or block, null if its card is no longer the one shown. */
  reported(requestId: string): TalkRequest | null;
  close(requestId: string): void;
  cancel(): void;
}

export function createPracticeCard(
  door: AnswerDoor,
  setTimer: (run: () => void, delayMs: number) => () => void,
): PracticeCardModel {
  let listeners: readonly (() => void)[] = [];
  /** The card that has been up for its first second. */
  let ready: string | null = null;
  let stopGuard: () => void = () => undefined;
  const said = new Set<string>();

  /** The words to say for this view: each card, text and "Connecting" once, however often it comes back. */
  function aloud(drawn: Drawn, name: string): string | null {
    if (drawn.kind === "none") return null;
    const words = drawn.kind === "card" ? cardSpoken(name) : drawn.kind === "text" ? drawn.text : drawn.title;
    const key = `${drawn.kind}:${drawn.kind === "connecting" ? words : drawn.requestId}`;
    if (said.has(key)) return null;
    said.add(key);
    return words;
  }

  const first = draw(door.snapshot());
  let view: CardView = { ...first, spoken: aloud(first, door.snapshot().name ?? SOMEONE) };
  const cardId = (of: CardView): string | null => (of.kind === "card" ? of.requestId : null);
  const guard = (requestId: string | null): void => {
    stopGuard();
    ready = null;
    stopGuard = requestId === null ? () => undefined : setTimer(() => (ready = requestId), CARD_GUARD_MS);
  };
  const update = (): void => {
    const drawn = draw(door.snapshot());
    const { spoken: before, ...shown } = view;
    if (JSON.stringify(drawn) === JSON.stringify(shown)) return;
    const same = drawn.kind === shown.kind && "requestId" in drawn && "requestId" in shown && drawn.requestId === shown.requestId;
    const was = cardId(view);
    view = { ...drawn, spoken: same ? before : aloud(drawn, door.snapshot().name ?? SOMEONE) };
    if (cardId(view) !== was) guard(cardId(view));
    for (const listener of listeners) listener();
  };
  const answered = (requestId: string): boolean => ready === requestId && cardId(view) === requestId;

  return {
    get: () => view,
    subscribe: (listener) => {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((item) => item !== listener);
      };
    },
    start: () => {
      const unsubscribe = door.subscribe(update);
      update();
      guard(cardId(view));
      return () => {
        unsubscribe();
        guard(null);
      };
    },
    yes: (requestId) => {
      if (answered(requestId)) door.yes(requestId);
    },
    notNow: (requestId) => {
      if (answered(requestId)) door.notNow(requestId);
    },
    reported: (requestId) => (cardId(view) === requestId ? door.snapshot().card : null),
    close: (requestId) => {
      if (view.kind === "text" && view.requestId === requestId) door.dismiss(requestId);
    },
    cancel: () => door.cancel(),
  };
}
