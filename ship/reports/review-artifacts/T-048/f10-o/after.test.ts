// Review only (F10, O): every way I know into an outbox that has been closed. Real client, real outbox, real panel; only fetch is replaced.
import * as React from "react";
import { ApiClient, SAFETY_ANSWER_LIMIT_MS } from "../../projects/yaarian/apps/mobile/src/api/client";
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
const report = { kind: "report", report: { targetAccountId: FRIEND, context: "chat", category: "harassment", text: W, messageId: M1 } } as never;
const block = { kind: "block", accountId: FRIEND } as never;

/** Everything of the box: maps, sets, arrays, plain values and objects; not the client, listeners' code or functions. */
function dump(box: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(box)) {
    if (typeof value === "function" || name === "api" || name === "clock" || name === "closed") continue;
    if (value instanceof Map || value instanceof Set) { if (value.size > 0) out[name] = [...value]; continue; }
    if (Array.isArray(value) ? value.length > 0 : Boolean(value)) out[name] = value;
  }
  return out;
}

function net() {
  const replies: ReturnType<typeof deferred<Response>>[] = [];
  const fetchImpl = jest.fn(() => { const one = deferred<Response>(); replies.push(one); return one.promise; });
  const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => "token", fetchImpl: fetchImpl as never });
  const say = async (at: number, status: number) => {
    replies[at]!.resolve(status === 204 ? new Response(null, { status }) : jsonResponse({ error: status === 400 ? "invalid_request" : status === 401 ? "unauthorized" : "internal" }, status));
    await jest.advanceTimersByTimeAsync(0);
  };
  return { api, replies, fetchImpl, say, limit: () => jest.advanceTimersByTimeAsync(SAFETY_ANSWER_LIMIT_MS) };
}
function kept(request: never) {
  const t = net();
  const bus = new EventBus();
  const box = new SafetyOutbox(t.api, bus);
  const since = box.started(request);
  box.failed(request, new Error("lost"));
  box.settled(since);
  box.keep(request, "fox", since);
  expect(box.getSnapshot()).toHaveLength(1);
  return { ...t, bus, box };
}

describe.each([["report", report], ["block", block]] as const)("A %s: 'Try again' under way at the close", (_kind, request) => {
  test.each([500, 400, 204])("answer %s", async (status) => {
    const t = kept(request);
    const retry = t.box.retry(FRIEND);
    t.box.close();
    await t.say(0, status);
    await retry;
    expect(dump(t.box)).toEqual({});
  });
  test.each([204, 500])("no answer in time, then %s", async (status) => {
    const t = kept(request);
    const retry = t.box.retry(FRIEND);
    t.box.close();
    await t.limit();
    await retry;
    expect(dump(t.box)).toEqual({});
    await t.say(0, status);
    expect(dump(t.box)).toEqual({});
  });
  test("closed again, block.applied and hold after it", async () => {
    const t = kept(request);
    const retry = t.box.retry(FRIEND);
    t.box.close();
    t.bus.publish({ type: "block.applied", accountId: FRIEND } as never);
    t.box.hold();
    t.box.close();
    await t.say(0, 500);
    await retry;
    expect(dump(t.box)).toEqual({});
  });
  test("a second 'Try again' and 'Close' on the closed box do nothing", async () => {
    const t = kept(request);
    const retry = t.box.retry(FRIEND);
    t.box.close();
    void t.box.retry(FRIEND);
    t.box.dismiss(FRIEND);
    t.box.read("chat");
    t.box.gone("chat");
    await t.say(0, 500);
    await retry;
    expect(t.fetchImpl).toHaveBeenCalledTimes(1);
    expect(dump(t.box)).toEqual({});
  });
});

test.each(["failed", "ok"] as const)("B: a Block again through the call's own way says %s after the close", async (result) => {
  const t = kept(block);
  const answer = deferred<"ok" | "failed">();
  const retry = t.box.retry(FRIEND, () => answer.promise);
  t.box.close();
  answer.resolve(result);
  await retry;
  expect(dump(t.box)).toEqual({});
});

test.each([[204, 500], [500, 204], [500, 500]])("C: an equal report is out too; after the close the answers are %s and %s", async (first, second) => {
  const t = kept(report);
  const since = t.box.started(report);
  const sending = t.api.report((report as { report: unknown }).report).then(() => t.box.sent(report), (error: unknown) => { t.box.failed(report, error); t.box.keep(report, "fox", since); }).finally(() => t.box.settled(since));
  const retry = t.box.retry(FRIEND);
  expect(t.fetchImpl).toHaveBeenCalledTimes(2);
  t.box.close();
  await t.say(0, first);
  await t.say(1, second);
  await Promise.all([sending, retry]);
  expect(dump(t.box)).toEqual({});
});

test("D: the retry's own 401 closes the session while the retry is under way (the real scope)", async () => {
  const t = net();
  const rejected = jest.fn();
  const scope = openScope({ rootApi: t.api, session: { sessionToken: "token" } as never, onRejected: rejected });
  const box = safetyOutboxFor(scope)!;
  const since = box.started(report);
  box.failed(report, new Error("lost"));
  box.settled(since);
  box.keep(report, "fox", since);
  const retry = box.retry(FRIEND);
  await t.say(0, 401);
  await retry;
  expect(scope.state).toBe("closed");
  expect(rejected).toHaveBeenCalledTimes(1);
  expect(dump(box)).toEqual({});
});

test("E: a sign-out with the real drain, the answer comes while it drains", async () => {
  const t = net();
  const scope = openScope({ rootApi: t.api, session: { sessionToken: "token" } as never, onRejected: jest.fn() });
  const box = safetyOutboxFor(scope)!;
  scope.owned("slow", () => ({ finish: () => new Promise<void>(() => undefined), close: () => undefined }));
  const since = box.started(report);
  box.failed(report, new Error("lost"));
  box.settled(since);
  box.keep(report, "fox", since);
  const retry = box.retry(FRIEND);
  void scope.drain();
  await jest.advanceTimersByTimeAsync(0);
  expect(scope.state).toBe("draining");
  await t.say(0, 500);
  await retry;
  expect(dump(box)).toEqual({});
});

// A panel that is still mounted after the close.
interface Props { children?: unknown; label?: string; onPress?: () => void; value?: string; onChange?: (value: string) => void; disabled?: boolean }
const elements = (node: unknown): React.ReactElement<Props>[] =>
  Array.isArray(node) ? node.flatMap(elements) : React.isValidElement<Props>(node) ? [node, ...elements(node.props.children)] : [];
function panel(open = true) {
  const t = net();
  const box = new SafetyOutbox(t.api, new EventBus());
  const clock = makeGuardClock();
  const mounted = mountShimmed(SafetyPanel, { api: t.api, outbox: box, target: { accountId: FRIEND, context: "chat", messageId: M1 }, now: clock.now, onBlocked: jest.fn(), openOnly: open, place: "card x" } as never, { followDeps: true });
  const tree = () => { mounted.render(); return elements(mounted.render()); };
  const button = (label: string) => tree().find(({ props }) => props.label === label)!.props;
  const field = () => tree().find(({ type }) => type === ReportWords)!.props;
  tree();
  clock.pass();
  return { ...t, box, clock, mounted, tree, button, field };
}

test("F1: a mounted form types a draft into the closed box", () => {
  const p = panel();
  p.box.close();
  p.field().onChange!(W);
  p.tree();
  expect(JSON.stringify(dump(p.box))).not.toContain(W);
  expect(p.field().value).toBe("");
});

test("F2: a mounted form that was typed in before the close is drawn again after it", () => {
  const p = panel();
  p.field().onChange!(W);
  p.tree();
  p.box.close();
  p.tree();
  p.field().onChange!(`${W}!`);
  p.tree();
  console.log(`NOTE F2 ${JSON.stringify(dump(p.box))}`);
  expect(JSON.stringify(dump(p.box))).not.toContain(W);
});

test("F3: 'Send report' drawn before the close is pressed after it (the words of the last drawing)", async () => {
  const p = panel();
  p.button("Harassment").onPress!();
  p.field().onChange!(W);
  const press = p.button("Send report").onPress!;
  p.box.close();
  press();
  await jest.advanceTimersByTimeAsync(0);
  console.log(`NOTE F3 under way: calls ${p.fetchImpl.mock.calls.length} ${JSON.stringify(dump(p.box))}`);
  if (p.fetchImpl.mock.calls.length > 0) await p.say(0, 500);
  console.log(`NOTE F3 after the answer ${JSON.stringify(dump(p.box))}`);
  expect(JSON.stringify(dump(p.box))).not.toContain(W);
});

test("F4: 'Send report' drawn and pressed after the close", async () => {
  const p = panel();
  p.button("Harassment").onPress!();
  p.field().onChange!(W);
  p.box.close();
  p.button("Send report").onPress!();
  await jest.advanceTimersByTimeAsync(0);
  if (p.fetchImpl.mock.calls.length > 0) await p.say(0, 500);
  p.mounted.unmount();
  console.log(`NOTE F4 calls ${p.fetchImpl.mock.calls.length} ${JSON.stringify(dump(p.box))}`);
  expect(dump(p.box)).toEqual({});
});

test("F5: a panel's own first send is under way at the close, then 500, and it goes away", async () => {
  const p = panel();
  p.button("Harassment").onPress!();
  p.field().onChange!(W);
  p.button("Send report").onPress!();
  p.box.close();
  await p.say(0, 500);
  p.tree();
  p.mounted.unmount();
  expect(dump(p.box)).toEqual({});
});
