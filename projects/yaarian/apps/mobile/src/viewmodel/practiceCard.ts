/**
 * What the card of the person who is asked shows, and what its taps do (T-041 S7 P9a, P9c). It reads only the snapshot
 * and the door of the runtime. Each tap names the request it was drawn for; both answers do nothing in the first second
 * of a card, also when it comes back after a call, and the second counts anew whenever something above the answers
 * changes (F-T-041-2479), so that a tap meant for what lay there before is no yes.
 */
import type { TalkRequest } from "@yaarian/shared";

import type { AnswerDoor } from "../practice/meeting";
import type { AnswerSnapshot } from "../practice/AnswerRuntime";
import { cardSpoken, cardTitle, connectingToText, moreText, promptSentence, saidText, IN_A_CALL_TEXT, SOMEONE } from "./practiceTexts";

export const CARD_GUARD_MS = 1_000;

/**
 * `spoken` is for the screen reader, and `spokenNumber` goes up with every new thing to say. The helper (P7a's
 * `useSpoken`) says `spoken` each time the number changes and `spoken` is not null, also when the words are the same as
 * before (the next card of another person without a name); the same number is the same saying. Null: nothing new.
 */
export type CardView = { spoken: string | null; spokenNumber: number } & (
  | { kind: "none" }
  | { kind: "card"; requestId: string; title: string; sentence: string; inCall: string | null; more: string | null }
  | { kind: "text"; requestId: string; text: string }
  | { kind: "connecting"; requestId: string; title: string }
);

type Drawn = CardView extends infer V ? (V extends CardView ? Omit<V, "spoken" | "spokenNumber"> : never) : never;

function draw(snapshot: AnswerSnapshot): Drawn {
  const name = snapshot.name ?? SOMEONE;
  if (snapshot.connecting) return { kind: "connecting", requestId: snapshot.answering!, title: connectingToText(name) };
  if (snapshot.text !== null) return { kind: "text", requestId: snapshot.answering!, text: saidText(snapshot.text) };
  const { card, inCall, more } = snapshot;
  if (card === null) return { kind: "none" };
  return {
    kind: "card", requestId: card.id, title: cardTitle(name), sentence: promptSentence(card.promptId, card.language),
    inCall: inCall ? IN_A_CALL_TEXT : null, more: more > 0 ? moreText(more) : null,
  };
}

/** What the answers' place depends on: null if there are none. */
const above = (of: Drawn): string | null =>
  of.kind === "card" ? JSON.stringify([of.requestId, of.title, of.sentence, of.inCall]) : null;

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
  /** The answers have lain where they are for a second. */
  let ready = false;
  let stopGuard: () => void = () => undefined;
  const said = new Set<string>();
  let spokenNumber = 0;

  /** What of this view was never said: each card, reason, text and "Connecting" once per request. */
  function aloud(drawn: Drawn, name: string): string | null {
    if (drawn.kind === "none") return null;
    const parts: [string, string][] =
      drawn.kind === "card"
        ? [["card", cardSpoken(name)], ...(drawn.inCall === null ? [] : [["inCall", drawn.inCall] as [string, string]])]
        : [[drawn.kind, drawn.kind === "text" ? drawn.text : drawn.title]];
    const fresh = parts.filter(([part]) => !said.has(`${part}:${drawn.requestId}`));
    for (const [part] of fresh) said.add(`${part}:${drawn.requestId}`);
    return fresh.length === 0 ? null : fresh.map(([, words]) => words).join(" ");
  }

  const spokenFor = (drawn: Drawn): Pick<CardView, "spoken" | "spokenNumber"> => {
    const spoken = aloud(drawn, door.snapshot().name ?? SOMEONE);
    if (spoken !== null) spokenNumber += 1;
    return { spoken, spokenNumber };
  };

  const first = draw(door.snapshot());
  let view: CardView = { ...first, ...spokenFor(first) };
  const drawnNow = (): Drawn => {
    const { spoken: _spoken, spokenNumber: _number, ...drawn } = view;
    return drawn;
  };
  const guard = (place: string | null): void => {
    stopGuard();
    ready = false;
    stopGuard = place === null ? () => undefined : setTimer(() => (ready = true), CARD_GUARD_MS);
  };
  /** Words stay until there are new ones, the same request and kind stay on screen. */
  const update = (): void => {
    const drawn = draw(door.snapshot());
    const shown = drawnNow();
    if (JSON.stringify(drawn) === JSON.stringify(shown)) return;
    const same = drawn.kind === shown.kind && "requestId" in drawn && "requestId" in shown && drawn.requestId === shown.requestId;
    const fresh = spokenFor(drawn);
    view = { ...drawn, ...(same && fresh.spoken === null ? { spoken: view.spoken, spokenNumber } : fresh) };
    if (above(drawn) !== above(shown)) guard(above(drawn));
    for (const listener of listeners) listener();
  };
  const cardId = (of: CardView): string | null => (of.kind === "card" ? of.requestId : null);
  const answered = (requestId: string): boolean => ready && cardId(view) === requestId;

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
      guard(above(drawnNow()));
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
