/**
 * What the card of the person who is asked shows, and what its taps do (T-041 S7 P9a, P9c). It reads only the snapshot
 * and the door of the runtime. Each tap names the request it was drawn for; both answers do nothing in the first second
 * of a card, also when it comes back after a call, and the second counts anew whenever something above the answers
 * changes (F-T-041-2479), so that a tap meant for what lay there before is no yes.
 */
import type { TalkRequest } from "@yaarian/shared";

import type { AnswerDoor } from "../practice/meeting";
import type { AnswerSnapshot } from "../practice/AnswerRuntime";
import {
  cardSpoken, cardTitle, connectingToText, moreText, promptSentence, saidText, IN_A_CALL_TEXT, MICROPHONE_TEXT, SOMEONE,
} from "./practiceTexts";

export const CARD_GUARD_MS = 1_000;

/**
 * `spoken` is for the screen reader, and `spokenNumber` goes up with every new thing to say. The helper (P7a's
 * `useSpoken`) says `spoken` each time the number changes and `spoken` is not null, also when the words are the same as
 * before (the next card of another person without a name); the same number is the same saying. Null: nothing new.
 */
export type CardView = { spoken: string | null; spokenNumber: number } & (
  | { kind: "none" }
  | { kind: "card"; requestId: string; title: string; sentence: string; inCall: string | null; more: string | null;
      noMicrophone: string | null }
  | { kind: "text"; requestId: string; text: string }
  | { kind: "connecting"; requestId: string; title: string }
);

type Drawn = CardView extends infer V ? (V extends CardView ? Omit<V, "spoken" | "spokenNumber"> : never) : never;

/** `refused`: the request whose yes found no microphone. */
function draw(snapshot: AnswerSnapshot, refused: string | null): Drawn {
  const name = snapshot.name ?? SOMEONE;
  if (snapshot.connecting) return { kind: "connecting", requestId: snapshot.answering!, title: connectingToText(name) };
  if (snapshot.text !== null) return { kind: "text", requestId: snapshot.answering!, text: saidText(snapshot.text) };
  const { card, inCall, more } = snapshot;
  if (card === null) return { kind: "none" };
  return {
    kind: "card", requestId: card.id, title: cardTitle(name), sentence: promptSentence(card.promptId, card.language),
    inCall: inCall ? IN_A_CALL_TEXT : null, more: more > 0 ? moreText(more) : null,
    noMicrophone: refused === card.id ? MICROPHONE_TEXT : null,
  };
}

/** What the answers' place depends on: null if there are none. */
const above = (of: Drawn): string | null =>
  of.kind === "card" ? JSON.stringify([of.requestId, of.title, of.sentence, of.inCall, of.noMicrophone]) : null;

export interface PracticeCardModel {
  get(): CardView;
  subscribe(listener: () => void): () => void;
  /** Follows the runtime until the returned function is called. */
  start(): () => void;
  /** A finger came down on one of the card's buttons, and went. */
  touch(): void;
  lift(): void;
  touchStart(): void;
  touchEnd(): void;
  touchCancel(): void;
  yes(requestId: string): void;
  notNow(requestId: string): void;
  /** The request to report or block, null if its card is no longer the one shown. */
  reported(requestId: string): TalkRequest | null;
  close(requestId: string): void;
  cancel(): void;
}

/** What was said, for each session's door: a card drawn anew, as after the report panel, says nothing twice (2633). */
const saidAt = new WeakMap<AnswerDoor, Set<string>>();

export function createPracticeCard(
  door: AnswerDoor,
  setTimer: (run: () => void, delayMs: number) => () => void,
): PracticeCardModel {
  let listeners: readonly (() => void)[] = [];
  /** The answers have lain where they are for a second. */
  let ready = false;
  let stopGuard: () => void = () => undefined;
  /** Counts the cards: a new number whenever the answers' place changes, the card goes or the component does. */
  let place = 0;
  /** The phone's question is up. */
  let asking = false;
  let refused: string | null = null;
  const said = saidAt.get(door) ?? new Set<string>();
  saidAt.set(door, said);
  let spokenNumber = 0;
  /** Something above "Report or block" has moved on the card that is up. */
  let moved = false;

  /** What of this view was never said: each card, reason, text and "Connecting" once per request. */
  function aloud(drawn: Drawn, name: string): string | null {
    if (drawn.kind === "none") return null;
    const parts: [string, string][] =
      drawn.kind === "card"
        ? [
            ["card", cardSpoken(name)],
            ...(drawn.inCall === null ? [] : [["inCall", drawn.inCall] as [string, string]]),
            ...(drawn.noMicrophone === null ? [] : [["microphone", drawn.noMicrophone] as [string, string]]),
          ]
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

  const first = draw(door.snapshot(), refused);
  let view: CardView = { ...first, ...spokenFor(first) };
  /** What `view` was drawn from, without its words. */
  let shown: Drawn = first;
  const guard = (answersAt: string | null, onSameCard = false): void => {
    stopGuard();
    moved = onSameCard;
    ready = false;
    place += 1;
    // Only clear a held touch when the card itself goes away or is replaced; a shift on the same card must still reject the touch that began before it (F-T-052-303, 346, 454).
    if (!onSameCard) {
      active = null;
      ended = null;
      touched = null;
    }
    stopGuard = answersAt === null ? () => undefined : setTimer(() => (ready = true), CARD_GUARD_MS);
  };
  /** Words stay until there are new ones, the same request and kind stay on screen. */
  const update = (): void => {
    const drawn = draw(door.snapshot(), refused);
    const before = shown;
    if (JSON.stringify(drawn) === JSON.stringify(before)) return;
    const same = drawn.kind === before.kind && "requestId" in drawn && "requestId" in before && drawn.requestId === before.requestId;
    const fresh = spokenFor(drawn);
    shown = drawn;
    view = { ...drawn, ...(same && fresh.spoken === null ? { spoken: view.spoken, spokenNumber } : fresh) };
    if (above(drawn) !== above(before)) guard(above(drawn), same && drawn.kind === "card");
    for (const listener of listeners) listener();
  };
  const cardId = (of: CardView): string | null => (of.kind === "card" ? of.requestId : null);
  /** Where the answers lay when the finger came down, -1 inside the guard; null without a finger (a screen reader). */
  let touched: { readonly place: number } | null = null;
  let active: { readonly place: number; count: number } | null = null;
  let ended: { readonly place: number } | null = null;
  /** The second is over, and was over when this touch began, for the card that is there now (F-T-052-303, 421). */
  const free = (): boolean => {
    const start = active?.place ?? ended?.place ?? touched?.place ?? null;
    return ready && (start === null || start === place);
  };
  const answered = (requestId: string): boolean => free() && cardId(view) === requestId;
  /** No microphone: the card stays and says why, again at every further tap. */
  const refuse = (requestId: string): void => {
    said.delete(`microphone:${requestId}`);
    if (refused !== requestId) {
      refused = requestId;
      update();
      return;
    }
    view = { ...view, spoken: MICROPHONE_TEXT, spokenNumber: (spokenNumber += 1) };
    for (const listener of listeners) listener();
  };
  /** The yes goes out only with the microphone, and only if the card has stood there all along since the tap. */
  const yes = async (requestId: string): Promise<void> => {
    if (asking || !answered(requestId)) return;
    const tappedAt = place;
    asking = true;
    const allowed = await door.microphone().catch(() => false);
    asking = false;
    if (place !== tappedAt) return;
    if (allowed) door.yes(requestId);
    else refuse(requestId);
  };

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
      guard(above(shown));
      return () => {
        unsubscribe();
        guard(null);
      };
    },
    touchStart: () => {
      // Keep the guard across any number of fingers on the same card until all end (F-T-052-517);
      // a replaced/gone card resets `active` inside `guard()` (F-T-052-454).
      if (active === null || (active.place !== -1 && active.place !== place)) active = { place: ready ? place : -1, count: 1 };
      else active = { place: active.place, count: active.count + 1 };
      ended = null;
    },
    touchEnd: (event?: { nativeEvent?: { touches?: readonly unknown[] } }) => {
      if (active === null) return;
      const remaining = event?.nativeEvent?.touches?.length;
      if (remaining === undefined ? active.count > 1 : remaining > 0) {
        active = { place: active.place, count: active.count - 1 };
        return;
      }
      const mine = { place: active.place };
      ended = mine;
      active = null;
      setTimeout(() => {
        if (ended === mine) ended = null;
      }, 0);
    },
    touchCancel: () => {
      active = null;
      ended = null;
      touched = null;
    },
    touch: () => {
      if (active === null) touched = { place: ready ? place : -1 };
    },
    // As in `tapGuard.ts`: React Native ends a touch BEFORE it tells the tap, so it is forgotten one turn later.
    lift: () => {
      if (active !== null) return;
      const mine = touched;
      setTimeout(() => {
        if (touched === mine) touched = null;
      }, 0);
    },
    yes: (requestId) => void yes(requestId),
    notNow: (requestId) => {
      if (!answered(requestId)) return;
      // Put away, it comes back only by my own ask, and then it is news (F-T-041-2651).
      for (const part of ["card", "inCall", "microphone"]) said.delete(`${part}:${requestId}`);
      if (refused === requestId) refused = null;
      door.notNow(requestId);
    },
    // Held like the answers when it has moved under a finger that meant "Yes" (F-T-041-2706).
    reported: (requestId) => (cardId(view) === requestId && (free() || !moved) ? door.snapshot().card : null),
    close: (requestId) => {
      if (view.kind === "text" && view.requestId === requestId) door.dismiss(requestId);
    },
    cancel: () => door.cancel(),
  };
}
