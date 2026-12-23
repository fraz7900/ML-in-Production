/** The whole signed-in app with REAL React (package test-renderer) and requests answered by hand. */
import * as React from "react";
import { act } from "react";

import { ApiError } from "@app/src/api/errors";
import { EventBus } from "@app/src/events/bus";
import { SignedInApp } from "@app/src/SignedInApp";
import { SessionScope } from "@app/src/sync/sessionScope";
import { FRIEND, FRIENDSHIP, ME } from "@app/test-support/fixtures";
import { callEvent, incoming, ringing, FakeClock } from "@app/test-support/callFakes";
import { deferred, sessionOf } from "@app/test-support/storageFakes";

interface Node { type: string; props: Record<string, unknown>; children: (Node | string)[] }
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createRoot } = require("test-renderer") as { createRoot: () => { render: (e: React.ReactElement) => void; unmount: () => void; container: Node } };
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export const all = (node: Node | string): Node[] => (typeof node === "string" ? [] : [node, ...node.children.flatMap(all)]);
export const textOf = (node: Node | string): string => (typeof node === "string" ? node : node.children.map(textOf).join(""));

export const MSG_1 = "msg_AAAAAAAAAAAAAAAAAAAAAA";
export const MSG_2 = "msg_BBBBBBBBBBBBBBBBBBBBBB";
export const THANKS = "Thanks, we received your report.";
export const BLOCK_DOUBT = "We don't know if this person is blocked. Please try again.";
export const OFFLINE = "Can't reach Yaarian. Check your connection.";
export const BOX_BLOCK = "We don't know if Sam is blocked. Try again.";
export const BOX_REPORT = "Your report about Sam may not have been sent. Try again.";

export interface Sent { kind: "block" | "report"; input: Record<string, unknown>; reply: ReturnType<typeof deferred<void>> }

export function world() {
  const sent: Sent[] = [];
  const request = (kind: Sent["kind"]) => (input: Record<string, unknown>) => {
    const reply = deferred<void>();
    sent.push({ kind, input, reply });
    return reply.promise;
  };
  const message = (id: string, words: string) => ({ id, friendshipId: FRIENDSHIP, from: FRIEND, text: words, sentAt: "2026-12-23T10:00:00.000Z" });
  const lateSuccess = new Set<(request: unknown) => void>();
  const api = {
    lateSuccess,
    block: request("block"),
    report: request("report"),
    listFriends: async () => ({ items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "Sam" }] }),
    listFriendRequests: async () => ({ items: [] }),
    getCatalog: async () => ({ interests: ["chess"], languages: ["en"] }),
    getMyProfile: async () => ({ accountId: ME, handle: "me", languages: ["en"], interests: ["chess"] }),
    listMessages: async () => ({ items: [message(MSG_1, "first bad message"), message(MSG_2, "second bad message")] }),
    discover: async () => ({ items: [{ accountId: FRIEND, handle: "Sam", languages: ["en"], interests: ["chess"] }], nextCursor: null }),
  };
  const scope = new SessionScope({ api: api as never, bus: new EventBus() });
  const open = async () => {
    const root = createRoot();
    await act(async () =>
      root.render(
        React.createElement(SignedInApp, { api: {} as never, session: { ...sessionOf("A"), accountId: ME as never }, wsOrigin: "wss://x.example.test", onSignOut: () => undefined, scope, environment: "test" as never }),
      ),
    );
    const texts = () => all(root.container).filter((n) => n.type === "Text");
    const see = () => texts().map(textOf).filter((t) => t !== "");
    /** The live lines, empty ones too: on a chat or profile the panel's two, then the box's one. */
    const live = () => texts().filter((n) => n.props.accessibilityLiveRegion === "polite").map(textOf);
    const buttons = (label: string) => all(root.container).filter((n) => n.props.accessibilityRole === "button" && textOf(n) === label);
    /** Without act: the caller groups several events between two drawings. */
    const tap = (label: string, nth = -1) => {
      const target = buttons(label).at(nth);
      if (target === undefined) throw new Error(`no button ${label} in ${see().join(" | ")}`);
      const props = target.props as { onPress?: () => void; onClick?: (e: unknown) => void };
      if (props.onPress !== undefined) props.onPress();
      else props.onClick?.({ stopPropagation: () => undefined });
    };
    const press = async (label: string, nth = -1) => act(async () => tap(label, nth));
    const report = async (reason: string) => {
      if (buttons("Send report").length === 0) await press("Report");
      await press(reason);
      await press("Send report");
    };
    return { see, live, tap, press, report, buttons, texts, close: () => act(async () => root.unmount()) };
  };
  const answerNow = (index: number, works: boolean) => (works ? sent[index]!.reply.resolve() : sent[index]!.reply.reject(new ApiError("network", 0)));
  const answer = async (index: number, works: boolean) => act(async () => answerNow(index, works));
  const publish = async (event: unknown) => act(async () => scope.bus.publish(event as never));
  const applied = () => publish({ type: "block.applied", accountId: FRIEND });
  const late = async (index: number) =>
    act(async () => lateSuccess.forEach((listener) => listener(sent[index]!.kind === "block" ? { kind: "block", accountId: FRIEND } : { kind: "report", report: sent[index]!.input })));
  const at = (ms: number) => new Date(Date.now() + ms).toISOString();
  const ring = (id: string) => publish(ringing({ ...incoming(new FakeClock()), id, createdAt: at(0), ringExpiresAt: at(60_000) } as never));
  return { sent, open, answer, answerNow, applied, late, ring, cancelled: (id: string) => publish(callEvent("call.cancelled", id)) };
}

export type World = ReturnType<typeof world>;
export type App = Awaited<ReturnType<World["open"]>>;
