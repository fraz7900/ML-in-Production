/**
 * T-033 S3e, review at ef354c3e (661): the whole signed-in app with REAL React (package test-renderer).
 * Run from projects/yaarian: node_modules/.bin/jest --maxWorkers=2 -c <this folder>/jest.cjs t033-s3e-opus-r5-real
 */
import * as React from "react";
import { act } from "react";

import { ApiError } from "@app/src/api/errors";
import { EventBus } from "@app/src/events/bus";
import { SignedInApp } from "@app/src/SignedInApp";
import { SessionScope } from "@app/src/sync/sessionScope";
import { FRIEND, FRIENDSHIP, ME } from "@app/test-support/fixtures";
import { CALL_B, callEvent, incoming, ringing, FakeClock } from "@app/test-support/callFakes";
import { deferred, sessionOf } from "@app/test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("@app/src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createRoot } = require("test-renderer") as { createRoot: () => { render: (e: React.ReactElement) => void; unmount: () => void; container: Node } };
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Node { type: string; props: Record<string, unknown>; children: (Node | string)[] }
const all = (node: Node | string): Node[] => (typeof node === "string" ? [] : [node, ...node.children.flatMap(all)]);
const text = (node: Node | string): string => (typeof node === "string" ? node : node.children.map(text).join(""));
const lines = (node: Node): string[] => all(node).filter((n) => n.type === "Text").map(text).filter((t) => t !== "");

const CALL_A = "call_DDDDDDDDDDDDDDDDDDDDDD";
const MSG_1 = "msg_AAAAAAAAAAAAAAAAAAAAAA";
const MSG_2 = "msg_BBBBBBBBBBBBBBBBBBBBBB";
const THANKS = "Thanks, we received your report.";
const DOUBT = "Your report about Sam may not have been sent. Try again.";

type Request = { kind: string; input: Record<string, unknown>; reply: ReturnType<typeof deferred<void>> };

function world() {
  const sent: Request[] = [];
  const request = (kind: string) => (input: Record<string, unknown>) => {
    const reply = deferred<void>();
    sent.push({ kind, input, reply });
    return reply.promise;
  };
  const message = (id: string, words: string) => ({ id, friendshipId: FRIENDSHIP, from: FRIEND, text: words, sentAt: "2026-12-23T10:00:00.000Z" });
  const api = {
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
    const see = () => lines(root.container);
    const buttons = (label: string) => all(root.container).filter((n) => n.props.accessibilityRole === "button" && text(n) === label);
    const press = async (label: string, nth = -1) => {
      const target = buttons(label).at(nth);
      if (target === undefined) throw new Error(`no button ${label} in ${see().join(" | ")}`);
      const props = target.props as { onPress?: () => void; onClick?: (e: unknown) => void };
      await act(async () => (props.onPress !== undefined ? props.onPress() : props.onClick?.({ stopPropagation: () => undefined })));
    };
    /** Opens the report form if it is shut (a success shuts it), picks the reason and sends. `nth` as in `press`. */
    const report = async (reason: string) => {
      if (buttons("Send report").length === 0) await press("Report");
      await press(reason);
      await press("Send report");
    };
    return { see, press, report, buttons };
  };
  const answer = async (index: number, works: boolean) =>
    act(async () => (works ? sent[index]!.reply.resolve() : sent[index]!.reply.reject(new ApiError("network", 0))));
  const publish = async (event: unknown) => act(async () => scope.bus.publish(event as never));
  const at = (ms: number) => new Date(Date.now() + ms).toISOString();
  const ring = (id: string) => publish(ringing({ ...incoming(new FakeClock()), id, createdAt: at(0), ringExpiresAt: at(60_000) } as never));
  return { sent, open, answer, ring, cancelled: (id: string) => publish(callEvent("call.cancelled", id)) };
}

const doubts = (seen: readonly string[]) => seen.filter((line) => line === DOUBT).length;
const inputs = (items: readonly Request[]) => items.map((item) => JSON.stringify(item.input, Object.keys(item.input).sort())).sort();
const say = (title: string, seen: readonly string[]) => process.stdout.write(`\n[${title}]\n   ${seen.join("\n   ")}\n`);

/** first sent, answered, second sent, answered; or both under way and answered in either order. */
const ORDERS = ["one after the other", "both under way, first answered first", "both under way, second answered first"] as const;
const OUTCOMES = [[true, true], [true, false], [false, true], [false, false]] as const;
const CASES = ORDERS.flatMap((order) => OUTCOMES.map(([a, b]) => [order, a, b] as const));

type World = ReturnType<typeof world>;
type App = Awaited<ReturnType<World["open"]>>;

async function two(w: World, order: (typeof ORDERS)[number], a: boolean, b: boolean, first: () => Promise<void>, second: () => Promise<void>) {
  await first();
  if (order === "one after the other") await w.answer(0, a);
  await second();
  if (order === "both under way, second answered first") await w.answer(1, b);
  if (order !== "one after the other") await w.answer(0, a);
  if (order !== "both under way, second answered first") await w.answer(1, b);
}

/** After leaving: one line iff something failed; Try again sends exactly that, once; when it works nothing is left. */
async function checkBox(w: World, app: App, failed: readonly Request[]) {
  expect(doubts(app.see())).toBe(failed.length > 0 ? 1 : 0);
  if (failed.length === 0) return;
  const before = w.sent.length;
  await app.press("Try again");
  expect(inputs(w.sent.slice(before))).toEqual(inputs(failed));
  for (let index = before; index < w.sent.length; index += 1) await w.answer(index, true);
  expect(doubts(app.see())).toBe(0);
  expect(app.buttons("Try again")).toHaveLength(0);
}

describe("A. two messages in one chat, every order", () => {
  test.each(CASES)("%s; first works %s, second works %s", async (order, a, b) => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    const about = (nth: number, reason: string) => async () => {
      await app.press("Report message", nth);
      await app.report(reason);
    };
    await two(w, order, a, b, about(0, "Someone under 18"), about(1, "Spam or scam"));
    expect(w.sent.map((item) => [item.input.messageId, item.input.category])).toEqual([[MSG_1, "minor_safety"], [MSG_2, "spam_or_scam"]]);
    await app.press("Back");
    await checkBox(w, app, [...(a ? [] : [w.sent[0]!]), ...(b ? [] : [w.sent[1]!])]);
  });
});

describe("A2. a report without a message, then one with a message", () => {
  test.each(CASES)("%s; first works %s, second works %s", async (order, a, b) => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await two(w, order, a, b, () => app.report("Hate"), async () => {
      await app.press("Report message", 1);
      await app.report("Hate");
    });
    expect(w.sent.map((item) => item.input.messageId)).toEqual([undefined, MSG_2]);
    await app.press("Back");
    await checkBox(w, app, [...(a ? [] : [w.sent[0]!]), ...(b ? [] : [w.sent[1]!])]);
  });
});

describe("A3. the profile, then the chat", () => {
  test.each(OUTCOMES)("profile works %s, chat works %s", async (a, b) => {
    const w = world();
    const app = await w.open();
    await app.press("Find friends");
    await app.press("chess");
    await app.press("Browse");
    await app.press("Samen · chess");
    await app.report("Hate");
    await w.answer(0, a);
    await app.press("Back");
    await app.press("Friends");
    await app.press("Sam");
    await app.press("Report message", 0);
    await app.report("Hate");
    await w.answer(1, b);
    await app.press("Back");
    await checkBox(w, app, [...(a ? [] : [w.sent[0]!]), ...(b ? [] : [w.sent[1]!])]);
  });
});

describe("A4. the same message with another reason (642), and three reports", () => {
  test.each(OUTCOMES)("one after the other; first works %s, second works %s: only the newest failure is held", async (a, b) => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Report message", 0);
    await app.report("Harassment");
    await w.answer(0, a);
    await app.report("Hate");
    await w.answer(1, b);
    await app.press("Back");
    await checkBox(w, app, b ? [] : [w.sent[1]!]);
  });

  test("message 1 fails, message 2 fails, message 1 with another reason works: only message 2 is left", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Report message", 0);
    await app.report("Harassment");
    await w.answer(0, false);
    await app.press("Report message", 1);
    await app.report("Hate");
    await w.answer(1, false);
    await app.press("Report message", 0);
    await app.report("Threats or violence");
    await w.answer(2, true);
    await app.press("Back");
    await checkBox(w, app, [w.sent[1]!]);
  });

  test("Try again: one works and one fails: the box stays for the one, and Close ends it", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Report message", 0);
    await app.report("Harassment");
    await w.answer(0, false);
    await app.press("Report message", 1);
    await app.report("Hate");
    await w.answer(1, false);
    await app.press("Back");
    await app.press("Try again");
    await w.answer(2, true);
    await w.answer(3, false);
    expect(doubts(app.see())).toBe(1);
    await app.press("Try again");
    expect(w.sent).toHaveLength(5);
    expect(w.sent[4]!.input).toEqual(w.sent[3]!.input);
    await app.press("Close");
    await w.answer(4, true);
    expect(doubts(app.see())).toBe(0);
  });
});

describe("B. two calls of the same person, through the call's own screen", () => {
  const PAIRS = OUTCOMES;

  test.each(PAIRS)("call 1 is reported, closed; call 2 is reported, closed (works: %s, %s): what does the box say?", async (a, b) => {
    const w = world();
    const app = await w.open();
    await w.ring(CALL_A);
    await app.report("Hate");
    await w.answer(0, a);
    await w.cancelled(CALL_A);
    await app.press("Close");
    await w.ring(CALL_B);
    await app.report("Threats or violence");
    await w.answer(1, b);
    await w.cancelled(CALL_B);
    await app.press("Close");
    expect(w.sent.map((item) => item.input.callId)).toEqual([CALL_A, CALL_B]);
    expect(doubts(app.see())).toBe(0); // documented today: Close on the ended call reads what that call's screen said
  });

  test("B2 call 1's report fails; call 2 replaces the ended call and its report works; Close: is the person told about the first?", async () => {
    const w = world();
    const app = await w.open();
    await w.ring(CALL_A);
    await app.report("Someone under 18");
    await w.answer(0, false);
    await w.cancelled(CALL_A);
    await w.ring(CALL_B); // the ended call was not closed: the next ring takes its place
    await app.report("Spam or scam");
    await w.answer(1, true);
    say("B2 call 2 after its report worked", app.see());
    expect(app.see()).toContain(THANKS);
    await w.cancelled(CALL_B);
    await app.press("Close");
    say("B2 after Close", app.see());
    expect(w.sent.map((item) => [item.input.callId, item.input.category])).toEqual([[CALL_A, "minor_safety"], [CALL_B, "spam_or_scam"]]);
    expect(doubts(app.see())).toBe(1);
  });

  test("B3 the same, but call 1's report fails only after call 2 rings and call 2 is not reported; Close", async () => {
    const w = world();
    const app = await w.open();
    await w.ring(CALL_A);
    await app.report("Someone under 18");
    await w.cancelled(CALL_A);
    await w.ring(CALL_B);
    await w.answer(0, false);
    say("B3 call 2 when call 1's report fails", app.see());
    await w.cancelled(CALL_B);
    await app.press("Close");
    say("B3 after Close", app.see());
    expect(doubts(app.see())).toBe(1);
  });

  test("B4 one call, a report fails, then a Block works, Close: the box says the report", async () => {
    const w = world();
    const app = await w.open();
    await w.ring(CALL_A);
    await app.report("Hate");
    await w.answer(0, false);
    await app.press("Block");
    await w.answer(1, true);
    say("B4", app.see());
    expect(doubts(app.see())).toBe(1);
  });
});

describe("C. orders the condition does not reach (facts, on the safe side)", () => {
  test("C1 the same message, both reasons under way: the first fails after the second was sent, the second works", async () => {
    const w = world();
    const app = await w.open();
    await app.press("Sam");
    await app.press("Report message", 0);
    await app.report("Harassment");
    await app.report("Hate");
    await w.answer(0, false);
    await w.answer(1, true);
    await app.press("Back");
    expect(doubts(app.see())).toBe(0);
  });
});
