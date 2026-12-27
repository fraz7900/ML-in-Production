// Review only (small bundle round 2, O). New cases: the flag on every path, started()'s two notices, and an open box beside main.
import { createHash } from "node:crypto";
import * as React from "react";
import { ApiClient } from "../../projects/yaarian/apps/mobile/src/api/client";
import { EventBus } from "../../projects/yaarian/apps/mobile/src/events/bus";
import { openScope } from "../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import { SafetyPanel } from "../../projects/yaarian/apps/mobile/src/ui/ReportPanel";
import { ReportWords } from "../../projects/yaarian/apps/mobile/src/ui/ReportWords";
import { SafetyOutbox, safetyOutboxFor } from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import { FRIEND, jsonResponse } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import { mountShimmed } from "../../projects/yaarian/apps/mobile/test-support/reactShim";
import { makeGuardClock } from "../../projects/yaarian/apps/mobile/test-support/safetyHelpers";
import { deferred } from "../../projects/yaarian/apps/mobile/test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../../projects/yaarian/apps/mobile/test-support/reactShim") as { shimmedReact: (real: object) => object }).shimmedReact(jest.requireActual("react")),
);
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const W = "He wrote this to me.";
const M1 = ("msg_" + "A".repeat(22)) as never;
const M2 = ("msg_" + "B".repeat(21) + "A") as never;
const make = (messageId: unknown, text: string | undefined, accountId: unknown = FRIEND) => ({ kind: "report", report: {
  targetAccountId: accountId, context: "chat", category: "harassment", ...(text === undefined ? {} : { text }), ...(messageId === undefined ? {} : { messageId }) } }) as never;

function dump(box: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(box)) {
    if (typeof value === "function" || ["api", "clock", "closed", "listeners", "sentListeners"].includes(name)) continue;
    if (value instanceof Map || value instanceof Set) { if (value.size > 0) out[name] = [...value]; continue; }
    if (Array.isArray(value) ? value.length > 0 : Boolean(value)) out[name] = value;
  }
  return out;
}
interface Props { children?: unknown; label?: string; onPress?: () => void; onChange?: (value: string) => void; disabled?: boolean }
const elements = (node: unknown): React.ReactElement<Props>[] =>
  Array.isArray(node) ? node.flatMap(elements) : React.isValidElement<Props>(node) ? [node, ...elements(node.props.children)] : [];

function panel() {
  const replies: ReturnType<typeof deferred<Response>>[] = [];
  const fetchImpl = jest.fn(() => { const one = deferred<Response>(); replies.push(one); return one.promise; });
  const rootApi = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => "token", fetchImpl: fetchImpl as never });
  const scope = openScope({ rootApi, session: { sessionToken: "token" } as never, onRejected: jest.fn() });
  scope.owned("slow", () => ({ finish: () => new Promise<void>(() => undefined), close: () => undefined }));
  const box = safetyOutboxFor(scope)!;
  const clock = makeGuardClock();
  const mounted = mountShimmed(SafetyPanel, { api: scope.api, outbox: box, target: { accountId: FRIEND, context: "chat", messageId: M1 }, now: clock.now, onBlocked: jest.fn(), openOnly: true, place: "card x" } as never, { followDeps: true });
  const tree = () => { mounted.render(); return elements(mounted.render()); };
  const button = (label: string) => tree().find(({ props }) => props.label === label)?.props;
  tree();
  clock.pass();
  button("Harassment")!.onPress!();
  tree().find(({ type }) => type === ReportWords)!.props.onChange!(W);
  clock.pass();
  const say = async (at: number, how: string) => {
    if (how === "204") replies[at]!.resolve(new Response(null, { status: 204 }));
    else if (how === "500" || how === "400" || how === "401") replies[at]!.resolve(jsonResponse({ error: "internal" }, Number(how)));
    else if (how === "lost") replies[at]!.reject(new TypeError("network"));
    if (how === "never") await jest.advanceTimersByTimeAsync(120_000);
    else await jest.advanceTimersByTimeAsync(0);
  };
  return { box, scope, fetchImpl, clock, button, tree, say, unmount: mounted.unmount };
}

// Criterion 1: the flag is free after every kind of answer, with the close before and after the press.
describe.each(["204", "500", "400", "401", "lost", "never"])("F the answer is %s", (how) => {
  test.each(["press, box closes", "press, drain", "drain, press", "press, drain, scope closes", "press, drain, panel goes", "press, suspend, drain"])("F flag is free, nothing kept, one request: %s", async (order) => {
    const p = panel();
    const press = p.button("Send report")!.onPress!;
    if (order === "drain, press") void p.scope.drain();
    press();
    if (order === "press, box closes") p.box.close();
    if (order === "press, suspend, drain") p.scope.suspend(true);
    if (/drain/.test(order) && order !== "drain, press") void p.scope.drain();
    p.clock.pass();
    press(); // the same drawn button
    if (/scope closes/.test(order)) p.scope.close();
    if (/panel goes/.test(order)) p.unmount();
    const during = p.box.getReportOnWay();
    const calls = p.fetchImpl.mock.calls.length;
    await p.say(0, how);
    expect({ during, calls, after: p.box.getReportOnWay(), kept: JSON.stringify(dump(p.box)).includes(W) }).toEqual({ during: true, calls: 1, after: false, kept: false });
  });
});

// The scope's own 5 s end while a press is under way, then a third press.
test("G after the answer in a draining sign-out: what a third press of the same drawn button does (told, to compare with main)", async () => {
  const p = panel();
  const press = p.button("Send report")!.onPress!;
  void p.scope.drain();
  press();
  await p.say(0, "204");
  p.clock.pass();
  press();
  console.log(`NOTE G requests ${p.fetchImpl.mock.calls.length} flag ${String(p.box.getReportOnWay())}`);
});

// Criterion 3: both notices of started(): toBox() and attempt().
describe.each([["with a message", make(M1, W)], ["without a message", make(undefined, W)], ["without words", make(M1, undefined)]] as const)("H report %s", (_name, request) => {
  test.each([1, 2, 3])("H a close at notice %i of started() leaves nothing", (n) => {
    const box = new SafetyOutbox({ lateSuccess: new Set() } as never, new EventBus());
    box.setDraft(FRIEND as never, W);
    // Another report's failure that a screen says goes to the box in started(): one more notice.
    const other = make(M2, "other words");
    const at = box.started(other);
    box.failed(other, new Error("x"));
    box.settled(at);
    box.show(other, "Sam", at, "chat");
    let seen = 0;
    box.subscribe(() => { if (++seen === n) box.close(); });
    const since = box.started(request);
    const closed = (box as unknown as { closed: boolean }).closed;
    const right = closed ? dump(box) : {};
    box.failed(request, new Error("x"));
    box.show(request, "Sam", since, "chat");
    box.keep(request, "Sam", since);
    box.settled(since);
    console.log(`NOTE H ${_name} notice ${n} closed ${String(closed)} since ${since}`);
    if (closed) expect([right, dump(box)]).toEqual([{}, {}]);
  });
});

// Criterion 4: long random runs on an open box. The log of everything visible is hashed; the hash must equal main's.
test("Z an open box, 400 random runs", async () => {
  const hash = createHash("sha256");
  let steps = 0;
  let sends = 0;
  const people = [FRIEND, FRIEND.slice(0, -1) + (FRIEND.endsWith("A") ? "B" : "A")];
  for (let run = 0; run < 400; run += 1) {
    let x = run * 7919 + 17;
    const dice = (n: number) => { x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff; return (x >>> 8) % n; };
    const waiting: ReturnType<typeof deferred<void>>[] = [];
    const log: unknown[] = [];
    const ask = (name: string) => jest.fn((body: unknown) => { sends += 1; log.push([name, body]); const one = deferred<void>(); waiting.push(one); return one.promise; });
    const box = new SafetyOutbox({ lateSuccess: new Set(), report: ask("report"), block: ask("block") } as never, new EventBus());
    let notices = 0;
    box.subscribe(() => { notices += 1; });
    box.onSent((request, unseen) => { log.push(["sent", request, unseen]); if (dice(2) === 0) log.push(box.claimThanks()); });
    const flying: [never, number][] = [];
    const pick = () => { const who = people[dice(2)]; return dice(4) === 0 ? ({ kind: "block", accountId: who }) as never : make([M1, M2, undefined][dice(3)], ["one", "two", undefined][dice(3)], who); };
    for (let step = 0; step < 40; step += 1) {
      steps += 1;
      const who = people[dice(2)] as never;
      const what = dice(13);
      if (what <= 2) { const request = pick(); const since = box.started(request); log.push(since); flying.push([request, since]); }
      else if (what <= 4 && flying.length > 0) {
        const [[request, since]] = flying.splice(dice(flying.length), 1) as [[never, number]];
        if (dice(3) === 0) { box.settled(since); box.sent(request, dice(2) === 0); }
        else { box.failed(request, new Error("x")); if (dice(2) === 0) box.show(request, "Sam", since, dice(2) === 0 ? "chat" : "profile"); else box.keep(request, "Sam", since); box.settled(since); }
      } else if (what <= 6) void box.retry(who);
      else if (what === 7 && waiting.length > 0) { const [one] = waiting.splice(dice(waiting.length), 1); if (dice(2) === 0) one!.resolve(); else one!.reject(new Error("x")); }
      else if (what === 8) box.dismiss(who);
      else if (what === 9) box.setDraft(who, ["one", "two", ""][dice(3)]!);
      else if (what === 10) box.gone(dice(2) === 0 ? "chat" : "profile");
      else if (what === 11) box.hold();
      else log.push(box.reportUnderWay(dice(2) === 0));
      await jest.advanceTimersByTimeAsync(0);
      log.push([what, notices, box.getReportOnWay(), box.getSnapshot(), box.getWaitingThanks(), dump(box)]);
    }
    hash.update(JSON.stringify(log));
  }
  console.log(`NOTE Z steps ${steps} sends ${sends} hash ${hash.digest("hex")}`);
  expect(sends).toBeGreaterThan(300);
});
