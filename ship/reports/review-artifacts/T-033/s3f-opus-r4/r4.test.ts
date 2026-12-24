/** Whole mounted app, real React renderer. Run with jest.cjs in this folder; COPY=old|pre for the two older commits. */
import { mkdirSync, writeFileSync } from "node:fs";
import * as React from "react";
import { act } from "react";
import { AccessibilityInfo, Platform } from "react-native";

import { ApiError } from "@app/src/api/errors";
import { EventBus } from "@app/src/events/bus";
import { SignedInApp } from "@app/src/SignedInApp";
import { SessionScope } from "@app/src/sync/sessionScope";
import { CALL_B, CALL_C, FakeClock, incoming, ringing } from "@app/test-support/callFakes";
import { FRIEND, FRIENDSHIP, ME } from "@app/test-support/fixtures";
import { deferred, sessionOf } from "@app/test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("@app/src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createRoot } = require("test-renderer");
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const KIM = "acct_KKKKKKKKKKKKKKKKKKKKKK";
const OFFLINE = "Can't reach Yaarian. Check your connection.";
const THANKS = "Thanks, we received your report.";
const BOX = "Your report about Sam may not have been sent. Try again.";
const COPY = process.env.COPY ?? "head";

const spoken: string[] = [];
jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation((t: string) => void spoken.push(t));
jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((t: string) => void spoken.push(t));
beforeEach(() => void spoken.splice(0));

const all = (n: any): any[] => (typeof n === "string" ? [] : [n, ...n.children.flatMap(all)]);
const text = (n: any): string => (typeof n === "string" ? n : n.children.map(text).join(""));

async function open() {
  const sent: any[] = [];
  const request = (kind: string) => (input: any) => {
    const reply = deferred<void>();
    sent.push({ kind, input, reply, done: false });
    return reply.promise;
  };
  const api = {
    block: request("block"),
    report: request("report"),
    listFriends: async () => ({ items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "Sam" }, { id: "frnd_K", friend: KIM, friendHandle: "Kim" }] }),
    listFriendRequests: async () => ({ items: [] }),
    getCatalog: async () => ({ interests: ["chess"], languages: ["en"] }),
    getMyProfile: async () => ({ accountId: ME, handle: "me", languages: ["en"], interests: ["chess"] }),
    listMessages: async () => ({ items: [] }),
    actOnCall: async () => new Promise(() => undefined),
    callAction: async () => new Promise(() => undefined),
  };
  const scope = new SessionScope({ api: api as never, bus: new EventBus() });
  const root = createRoot();
  await act(async () =>
    root.render(React.createElement(SignedInApp, { api: {} as never, session: { ...sessionOf("A"), accountId: ME as never }, wsOrigin: "wss://x.example.test", onSignOut: () => undefined, scope, environment: "test" as never })),
  );
  const nodes = () => all(root.container);
  const see = () => nodes().filter((n) => n.type === "Text").map(text).filter((t) => t !== "");
  const button = (label: string) => nodes().filter((n) => n.props.accessibilityRole === "button" && text(n) === label).at(-1);
  const press = async (label: string) => {
    const target = button(label);
    if (target === undefined) throw new Error(`no button ${label} in ${see().join(" | ")}`);
    await act(async () => (target.props.onPress ? target.props.onPress() : target.props.onClick({ stopPropagation: () => undefined })));
  };
  const at = (ms: number) => new Date(Date.now() + ms).toISOString();
  const ring = async (over: object = {}) =>
    act(async () => scope.bus.publish(ringing({ ...incoming(new FakeClock()), createdAt: at(0), ringExpiresAt: at(60_000), ...over } as never) as never));
  const settle = async (i: number, ok: boolean, code = "network") => {
    sent[i].done = true;
    await act(async () => (ok ? sent[i].reply.resolve() : sent[i].reply.reject(new ApiError(code as never, 0))));
  };
  const live = () => nodes().filter((n) => n.props.accessibilityLiveRegion === "polite").map(text).filter((t) => t !== "");
  const submit = async (category: string) => {
    if (button("Send report") === undefined) await press("Report");
    await press(category);
    await press("Send report");
  };
  return { sent, see, press, button, ring, settle, live, submit, close: async () => act(async () => root.unmount()) };
}
const log = (title: string, seen: unknown) => process.stdout.write(`\n[${COPY}/${process.env.MUT ?? "-"}] ${title}: ${JSON.stringify(seen)}\n`);

/** Every order of answers and every outcome of three different reports about the same person. */
test("783 three reports, every order and outcome", async () => {
  const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  const categories = ["Harassment", "Spam or scam", "Someone under 18"];
  const wrong: string[] = [];
  let runs = 0;
  for (const order of orders)
    for (let bits = 0; bits < 8; bits++) {
      const ok = [0, 1, 2].map((i) => (bits & (1 << i)) !== 0);
      spoken.splice(0);
      const w = await open();
      await w.press("Sam");
      for (const category of categories) await w.submit(category);
      const name = `order ${order.join("")} ok ${ok.map(Number).join("")}`;
      const failed: number[] = [];
      let written = -1; // the latest report whose failure the line says; a thanks for a later one ends it (783)
      for (const i of order) {
        const heard = spoken.length;
        const formWasOpen = w.button("Send report") !== undefined;
        await w.settle(i, ok[i]!);
        if (!ok[i]) failed.push(i);
        const later = written > i;
        written = ok[i] ? (later ? written : -1) : Math.max(written, i);
        const says = w.see().filter((t) => t === OFFLINE || t === THANKS);
        const expected = ok[i] && !later ? THANKS : OFFLINE;
        if (says.join() !== expected) wrong.push(`${name}: after ${i} the line says ${says.join()} not ${expected}`);
        if (!ok[i] && spoken.slice(heard).includes(THANKS)) wrong.push(`${name}: false thanks after ${i}`);
        if (ok[i] && later && formWasOpen && w.button("Send report") === undefined) wrong.push(`${name}: the form closed over a later failure`);
      }
      await w.press("Back");
      if (w.see().includes(BOX) !== failed.length > 0) wrong.push(`${name}: box after Back ${w.see().includes(BOX)}, failed ${failed.join()}`);
      runs += 1;
      await w.close();
    }
  log("783 runs", runs);
  log("783 wrong", wrong);
  expect(wrong).toEqual([]);
}, 60_000);

/** The limit the author names: one more report about the same thing after the thanks. */
test("783 limit: what the person was told before the older failure counts as read", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Harassment");
  await w.submit("Someone under 18");
  await w.settle(0, false);
  const between = w.see().includes(OFFLINE);
  await w.settle(1, true);
  await w.submit("Spam or scam");
  await w.settle(2, true);
  await w.press("Back");
  log("limit", { writtenBetween: between, spoken, box: w.see().includes(BOX) });
  await w.close();
});

/** F-T-033-821: the same limit where nobody could have read the older failure: both answers came while a call lay over the chat. */
test("821 the older failure under a call, then the thanks, then one more report: is it ever told?", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Someone under 18");
  await w.submit("Harassment");
  await w.ring({ id: CALL_B, caller: KIM });
  await w.settle(0, false);
  await w.settle(1, true);
  await w.press("Decline");
  await w.press("Close");
  const after = w.see().filter((t) => t === OFFLINE || t === THANKS);
  await w.submit("Spam or scam");
  await w.settle(2, true);
  await w.press("Back");
  log("821", { after, spoken, box: w.see().includes(BOX) });
  expect(w.see()).toContain(BOX);
  await w.close();
});

/** Two failures with different words: the older one, arriving last, writes its words; the line stays the later report's. */
test("783 two failures with different words", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Harassment");
  await w.submit("Spam or scam");
  await w.submit("Someone under 18");
  await w.settle(2, false);
  await w.settle(0, false, "rate_limited");
  const words = w.see().filter((t) => w.live().includes(t));
  await w.settle(1, true);
  log("different words", { words, after: w.live(), spoken });
  expect(w.live()).not.toContain(THANKS);
  await w.press("Back");
  expect(w.see()).toContain(BOX);
  await w.close();
});

/** Seeded scripts on the call's screen; the trace must be the one of 988083c7. Blocks and at most one report, no chat below. */
const TRACES = `${__dirname}/traces`;
test.each(["ios", "android"] as const)("%s: call scripts, trace written for comparison", async (system) => {
  const os = jest.replaceProperty(Platform, "OS", system);
  const traces: unknown[] = [];
  for (let seed = 1; seed <= 120; seed++) {
    let state = seed * 2654435761;
    const next = (n: number) => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return (state >> 8) % n;
    };
    spoken.splice(0);
    const w = await open();
    const trace: unknown[] = [];
    let reported = false;
    const ids = [undefined, CALL_B, CALL_C];
    let rings = 0;
    for (let step = 0; step < 12; step++) {
      const options: [string, () => Promise<unknown>][] = [];
      if (rings < 3) {
        const id = ids[rings];
        const over = id === undefined ? {} : { id };
        options.push(["ring Sam", () => (rings++, w.ring(over))], ["ring Kim", () => (rings++, w.ring({ ...over, caller: KIM }))]);
      }
      for (const label of ["Decline", "Close", "Block", "Block", "Try again"]) if (w.button(label) !== undefined) options.push([label, () => w.press(label)]);
      if (!reported && w.button("Report") !== undefined) options.push(["report", () => ((reported = true), w.submit("Harassment"))]);
      w.sent.forEach((item, i) => {
        if (!item.done) options.push([`fail ${i}`, () => w.settle(i, false)], [`fail ${i}`, () => w.settle(i, false)], [`ok ${i}`, () => w.settle(i, true)]);
      });
      if (options.length === 0) break;
      const [name, run] = options[next(options.length)]!;
      const heard = spoken.length;
      await run();
      trace.push([name, spoken.slice(heard), w.live(), w.see()]);
    }
    traces.push({ seed, trace });
    await w.close();
  }
  mkdirSync(TRACES, { recursive: true });
  writeFileSync(`${TRACES}/${COPY}-${system}.json`, JSON.stringify(traces, null, 1));
  const steps = traces.flatMap((t: any) => t.trace);
  log(`${system} steps, spoken steps, failed blocks shown`, [steps.length, steps.filter((s: any) => s[1].length > 0).length, steps.filter((s: any) => s[3].some((x: string) => x.startsWith("We don't know"))).length]);
  os.restore();
}, 90_000);
