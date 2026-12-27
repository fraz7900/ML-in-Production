// Review only (F8, O): real panel, real client, real outbox; only fetch and the renderer are replaced. Shared by my probes.
import * as React from "react";
import { ApiClient, SAFETY_ANSWER_LIMIT_MS } from "../../projects/yaarian/apps/mobile/src/api/client";
import { EventBus } from "../../projects/yaarian/apps/mobile/src/events/bus";
import { REPORT_THANKS_TEXT, SafetyPanel } from "../../projects/yaarian/apps/mobile/src/ui/ReportPanel";
import { ReportWords } from "../../projects/yaarian/apps/mobile/src/ui/ReportWords";
import { callPlace, SafetyOutbox } from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import { FRIEND, jsonResponse } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import { mountShimmed } from "../../projects/yaarian/apps/mobile/test-support/reactShim";
import { makeGuardClock } from "../../projects/yaarian/apps/mobile/test-support/safetyHelpers";
import { deferred } from "../../projects/yaarian/apps/mobile/test-support/storageFakes";

export const LIMIT = SAFETY_ANSWER_LIMIT_MS;
export const M1 = ("msg_" + "A".repeat(22)) as never;
export const M2 = ("msg_" + "B".repeat(22)) as never;
export const C1 = ("call_" + "A".repeat(22)) as never;
export const C2 = ("call_" + "B".repeat(22)) as never;
export const PLACES = {
  chat: { context: "chat" },
  profile: { context: "profile" },
  m1: { context: "chat", messageId: M1 },
  m2: { context: "chat", messageId: M2 },
  call1: { context: "call", callId: C1 },
  call2: { context: "call", callId: C2 },
} as const;
export type PlaceName = keyof typeof PLACES;
export const scopeOf = (name: PlaceName): string => {
  const { context, messageId } = PLACES[name] as { context: string; messageId?: string };
  return `${context}\0${messageId ?? ""}`;
};

interface Props { children?: unknown; label?: string; text?: string | null; onPress?: () => void; value?: string; onChange?: (value: string) => void; disabled?: boolean }
function elements(node: unknown): React.ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement<Props>(node)) return [];
  return [node, ...elements(node.props.children)];
}

export function world() {
  const replies: { reply: ReturnType<typeof deferred<Response>>; body: { text?: string }; done: boolean }[] = [];
  const fetchImpl = jest.fn((_url: unknown, init?: { body?: unknown }) => {
    const reply = deferred<Response>();
    replies.push({ reply, body: JSON.parse(String(init?.body)), done: false });
    return reply.promise;
  });
  const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => "token", fetchImpl: fetchImpl as never });
  const box = new SafetyOutbox(api, new EventBus());
  const flush = () => jest.advanceTimersByTimeAsync(0);
  const answer = async (index: number, how: "ok" | "refused" | "broken") => {
    const one = replies[index]!;
    one.done = true;
    one.reply.resolve(how === "ok" ? new Response(null, { status: 204 }) : jsonResponse({ error: how === "refused" ? "invalid_request" : "internal" }, how === "refused" ? 400 : 500));
    await flush();
  };
  const clock = makeGuardClock();
  const form = (name: PlaceName) => {
    const message = "messageId" in PLACES[name];
    const call = PLACES[name].context === "call";
    const mounted = mountShimmed(SafetyPanel, {
      api, outbox: box, target: { ...PLACES[name], accountId: FRIEND } as never, now: clock.now, onBlocked: () => undefined, openOnly: message,
      ...(call ? { place: callPlace((PLACES[name] as { callId: string }).callId), blockFailureSeen: () => true, blockPeer: async () => { await api.block({ accountId: FRIEND }); return "ok" as const; } } : {}),
    } as never, { followDeps: true });
    const tree = () => { mounted.render(); return elements(mounted.render()); };
    const button = (label: string) => tree().find(({ props }) => props.label === label)?.props;
    const field = () => tree().find(({ type }) => type === ReportWords)?.props;
    const open = () => {
      if (field() === undefined) button("Report")!.onPress!();
      tree();
      clock.pass();
      button("Harassment")!.onPress!();
      tree();
    };
    return {
      name, open, button, field, tree,
      press: (label: string) => { button(label)!.onPress!(); tree(); },
      type: (words: string) => { field()!.onChange!(words); tree(); },
      words: () => field()?.value,
      sendable: () => { const send = button("Send report"); return send !== undefined && send.disabled !== true; },
      thanked: () => tree().some(({ props }) => props.text === REPORT_THANKS_TEXT),
      leave: () => mounted.unmount(),
    };
  };
  /** The call's own "Close", as CallLayer does it. */
  const closeCall = (name: "call1" | "call2") => { box.read("call"); box.giveUpDraft(FRIEND, callPlace(PLACES[name].callId)); };
  const draft = (name: PlaceName) => box.draftFor(FRIEND, scopeOf(name));
  const late = () => jest.advanceTimersByTimeAsync(LIMIT);
  return { box, api, replies, fetchImpl, answer, form, flush, late, draft, closeCall, person: FRIEND };
}
