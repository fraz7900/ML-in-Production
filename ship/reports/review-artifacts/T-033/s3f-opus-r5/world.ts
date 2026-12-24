/** The whole signed-in app, really mounted, with the real ApiClient for block and report (30 s limit, late success). */
import * as React from "react";
import { act } from "react";
import { AccessibilityInfo } from "react-native";

import { ApiClient } from "@app/src/api/client";
import { EventBus } from "@app/src/events/bus";
import { SignedInApp } from "@app/src/SignedInApp";
import { SessionScope } from "@app/src/sync/sessionScope";
import { safetyOutboxFor } from "@app/src/viewmodel/safetyOutbox";
import { FakeClock, incoming, ringing } from "@app/test-support/callFakes";
import { FRIEND, FRIENDSHIP, ME } from "@app/test-support/fixtures";
import { deferred, sessionOf } from "@app/test-support/storageFakes";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createRoot } = require("test-renderer");
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

export const KIM = "acct_KKKKKKKKKKKKKKKKKKKKKK";
export const SAM = FRIEND as string;
export const OFFLINE = "Can't reach Yaarian. Check your connection.";
export const THANKS = "Thanks, we received your report.";
export const BOX_SAM = "Your report about Sam may not have been sent. Try again.";

export const spoken: { text: string; queue: boolean }[] = [];
export function listen(): void {
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((t: string, o: any) => void spoken.push({ text: t, queue: o.queue === true }));
}

const all = (n: any): any[] => (typeof n === "string" ? [] : [n, ...n.children.flatMap(all)]);
const text = (n: any): string => (typeof n === "string" ? n : n.children.map(text).join(""));

export async function open() {
  const sent: { kind: "block" | "report"; body: any; key: string; at: number; reply: ReturnType<typeof deferred<Response>>; state: "open" | "late" | "done" }[] = [];
  const fetchImpl = (url: string, init: any) => {
    const reply = deferred<Response>();
    const kind = url.endsWith("reports") ? "report" : "block";
    const body = JSON.parse(init.body);
    sent.push({ kind, body, key: JSON.stringify(body, Object.keys(body).sort()), at: Date.now(), reply, state: "open" });
    return reply.promise;
  };
  const client = new ApiClient({ baseUrl: "https://x.example.test", fetchImpl: fetchImpl as never, getToken: () => "t" });
  const message = (id: string, words: string) => ({ id, friendshipId: FRIENDSHIP, sender: FRIEND, senderId: FRIEND, from: FRIEND, text: words, createdAt: "2026-12-23T10:00:00.000Z", sentAt: "2026-12-23T10:00:00.000Z" });
  const api = {
    lateSuccess: client.lateSuccess,
    block: (input: unknown) => client.block(input),
    report: (input: unknown) => client.report(input),
    listFriends: async () => ({ items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "Sam" }, { id: "frnd_KKKKKKKKKKKKKKKKKKKKKK", friend: KIM, friendHandle: "Kim" }] }),
    listFriendRequests: async () => ({ items: [] }),
    getCatalog: async () => ({ interests: ["chess"], languages: ["en"] }),
    getMyProfile: async () => ({ accountId: ME, handle: "me", languages: ["en"], interests: ["chess"] }),
    listMessages: async () => ({ items: [message("msg_AAAAAAAAAAAAAAAAAAAAAA", "one"), message("msg_BBBBBBBBBBBBBBBBBBBBBB", "two")] }),
    discover: async () => ({ items: [{ accountId: FRIEND, handle: "Sam", languages: ["en"], interests: ["chess"] }], nextCursor: null }),
    actOnCall: async () => new Promise(() => undefined),
    callAction: async () => new Promise(() => undefined),
  };
  const scope = new SessionScope({ api: api as never, bus: new EventBus() });
  const outbox = safetyOutboxFor(scope)!;
  const root = createRoot();
  await act(async () =>
    root.render(React.createElement(SignedInApp, { api: {} as never, session: { ...sessionOf("A"), accountId: ME as never }, wsOrigin: "wss://x.example.test", onSignOut: () => undefined, scope, environment: "test" as never })),
  );
  const nodes = () => all(root.container);
  const see = () => nodes().filter((n) => n.type === "Text").map(text).filter((t) => t !== "");
  const buttons = (label: string) => nodes().filter((n) => n.props.accessibilityRole === "button" && text(n) === label);
  const button = (label: string, nth = -1) => buttons(label).at(nth);
  const off = (node: any) => node.props.accessibilityState?.disabled === true;
  /** A press as a finger does it: nothing happens on a disabled button. */
  const press = async (label: string, nth = -1) => {
    const target = button(label, nth);
    if (target === undefined) throw new Error(`no button ${label} in ${see().join(" | ")}`);
    if (off(target)) return false;
    await act(async () => (target.props.onPress ? target.props.onPress() : target.props.onClick({ stopPropagation: () => undefined })));
    return true;
  };
  const at = (ms: number) => new Date(Date.now() + ms).toISOString();
  const ring = async (over: object = {}) =>
    act(async () => scope.bus.publish(ringing({ ...incoming(new FakeClock()), createdAt: at(0), ringExpiresAt: at(60_000), ...over } as never) as never));
  const answer = async (i: number, how: "ok" | "lost" | "limited") => {
    sent[i]!.state = "done";
    await act(async () => {
      if (how === "ok") sent[i]!.reply.resolve(new Response(null, { status: 204 }));
      else if (how === "lost") sent[i]!.reply.reject(new Error("gone"));
      else sent[i]!.reply.resolve(new Response(JSON.stringify({ error: { code: "rate_limited", message: "x" } }), { status: 429 }));
      await jest.advanceTimersByTimeAsync(0);
    });
  };
  const wait = async (ms: number) => {
    await act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
    for (const item of sent) if (item.state === "open" && Date.now() - item.at >= 30_000) item.state = "late";
  };
  const send = () => button("Send report") ?? button("Sending…");
  const submit = async (category = "Harassment") => {
    if (send() === undefined) await press("Report");
    await press(category);
    return button("Send report") === undefined ? false : await press("Send report");
  };
  const live = () => nodes().filter((n) => n.props.accessibilityLiveRegion === "polite").map(text).filter((t) => t !== "");
  const profile = async () => {
    await press("Find friends");
    if (button("Samen · chess") === undefined) {
      if (off(button("Browse"))) await press("chess");
      await press("Browse");
    }
    await press("Samen · chess");
  };
  const sentKeys = () => sent.map((item) => `${item.kind}:${item.body.category ?? ""}`);
  return { sent, sentKeys, scope, outbox, see, press, button, buttons, off, ring, answer, wait, send, submit, live, profile, nodes, close: async () => act(async () => root.unmount()) };
}
