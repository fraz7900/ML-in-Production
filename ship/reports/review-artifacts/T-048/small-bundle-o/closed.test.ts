// Review only (small bundle, O). Real outbox, real client, real panel; only fetch is replaced.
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
const report = { kind: "report", report: { targetAccountId: FRIEND, context: "chat", category: "harassment", text: W, messageId: M1 } } as never;
const plain = { kind: "report", report: { targetAccountId: FRIEND, context: "chat", category: "harassment", text: W } } as never;
const block = { kind: "block", accountId: FRIEND } as never;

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
  const fetchImpl = jest.fn((_url: string, _init: { body: string }) => { const one = deferred<Response>(); replies.push(one); return one.promise; });
  const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => "token", fetchImpl: fetchImpl as never });
  const say = async (at: number, status: number) => {
    replies[at]!.resolve(status === 204 ? new Response(null, { status }) : jsonResponse({ error: "internal" }, status));
    await jest.advanceTimersByTimeAsync(0);
  };
  return { api, fetchImpl, say };
}
function kept(...requests: never[]) {
  const t = net();
  const box = new SafetyOutbox(t.api, new EventBus());
  for (const request of requests) {
    const since = box.started(request);
    box.failed(request, new Error("lost"));
    box.settled(since);
    box.keep(request, "fox", since);
  }
  return { ...t, box };
}

// Point 1
test.each([["report", report], ["report without a message", plain], ["block", block]] as const)("P1 started, failed, show, keep, settled on a closed box: %s", (_name, request) => {
  const t = kept(request);
  t.box.close();
  const since = t.box.started(request);
  t.box.failed(request, new Error("x"));
  t.box.show(request, "fox", since, "chat");
  t.box.keep(request, "fox", since);
  t.box.settled(since);
  t.box.sent(request, true);
  expect([since, dump(t.box)]).toEqual([0, {}]);
});

// Point 2: close at the n-th notice of a retry, for every n; what was marked right then, what was sent.
describe.each([["block", [block]], ["report with a message", [report]], ["report without one", [plain]], ["both", [block, report]]] as const)("P2 retry of %s", (_name, requests) => {
  test.each([1, 2, 3, 4])("closed at notice %i", async (n) => {
    const t = kept(...(requests as unknown as never[]));
    let seen = 0;
    let before = -1;
    const blockPeer = jest.fn(async () => { await t.api.block({ accountId: FRIEND } as never); return "ok" as const; });
    t.box.subscribe(() => { if (++seen === n) { before = t.fetchImpl.mock.calls.length; t.box.close(); } });
    const retry = t.box.retry(FRIEND, blockPeer);
    await jest.advanceTimersByTimeAsync(0);
    const after = t.fetchImpl.mock.calls.length;
    const marked = dump(t.box);
    if (before < 0) { // fewer notices before the first answer
      for (let at = 0; at < after; at += 1) await t.say(at, 500);
      await retry;
      return;
    }
    for (let at = 0; at < after; at += 1) await t.say(at, 500);
    await retry;
    expect({ sentAfterClose: after - before, marked, left: dump(t.box) }).toEqual({ sentAfterClose: 0, marked: {}, left: {} });
  });
});
test("P2 the call's own Block closes the box at once (blockPeer): the report beside it is not sent", async () => {
  const t = kept(block, report);
  const retry = t.box.retry(FRIEND, async () => { t.box.close(); return "failed"; });
  expect([t.fetchImpl.mock.calls.length, dump(t.box)]).toEqual([0, {}]);
  await retry;
  expect(dump(t.box)).toEqual({});
});
test("P1b a listener closes the box inside started() itself: nothing with words stays", () => {
  const t = kept();
  const stop = t.box.subscribe(() => { stop(); t.box.close(); });
  const since = t.box.started(report);
  t.box.settled(since);
  expect(JSON.stringify(dump(t.box))).not.toContain(W);
});

// The reset in close(): a panel whose report is under way.
interface Props { children?: unknown; label?: string; onPress?: () => void; onChange?: (value: string) => void; disabled?: boolean }
const elements = (node: unknown): React.ReactElement<Props>[] =>
  Array.isArray(node) ? node.flatMap(elements) : React.isValidElement<Props>(node) ? [node, ...elements(node.props.children)] : [];
function panel(real = false) {
  const t = net();
  const scope = real ? openScope({ rootApi: t.api, session: { sessionToken: "token" } as never, onRejected: jest.fn() }) : null;
  const box = scope === null ? new SafetyOutbox(t.api, new EventBus()) : safetyOutboxFor(scope)!;
  const clock = makeGuardClock();
  const mounted = mountShimmed(SafetyPanel, { api: scope?.api ?? t.api,outbox: box, target: { accountId: FRIEND, context: "chat", messageId: M1 }, now: clock.now, onBlocked: jest.fn(), openOnly: true, place: "card x" } as never, { followDeps: true });
  const tree = () => { mounted.render(); return elements(mounted.render()); };
  const button = (label: string) => tree().find(({ props }) => props.label === label)!.props;
  tree();
  clock.pass();
  button("Harassment").onPress!();
  tree().find(({ type }) => type === ReportWords)!.props.onChange!(W);
  return { ...t, box, button, clock, tree, scope };
}
test("R4 the real scope drains at a sign-out (a report may still leave); the retained button is pressed again", async () => {
  const p = panel(true);
  p.scope!.owned("slow", () => ({ finish: () => new Promise<void>(() => undefined), close: () => undefined }));
  const press = p.button("Send report").onPress!;
  press();
  void p.scope!.drain();
  press();
  await jest.advanceTimersByTimeAsync(0);
  console.log(`NOTE R4 ${p.scope!.state} same words twice: ${new Set(p.fetchImpl.mock.calls.map(([, init]) => init.body)).size === 1 && p.fetchImpl.mock.calls.length === 2}`);
  expect(p.fetchImpl).toHaveBeenCalledTimes(1);
});
test("R5 the same after the session's 401 closed the scope: nothing leaves", async () => {
  const p = panel(true);
  const press = p.button("Send report").onPress!;
  press();
  p.scope!.close();
  press();
  await jest.advanceTimersByTimeAsync(0);
  expect(p.fetchImpl).toHaveBeenCalledTimes(1);
});
test("R1 the same drawn 'Send report' pressed twice, open box: one send", async () => {
  const p = panel();
  const press = p.button("Send report").onPress!;
  press();
  press();
  await jest.advanceTimersByTimeAsync(0);
  expect(p.fetchImpl).toHaveBeenCalledTimes(1);
});
test("R2 the same drawn 'Send report' pressed, box closed, pressed again: no second send", async () => {
  const p = panel();
  const press = p.button("Send report").onPress!;
  press();
  p.box.close();
  press();
  await jest.advanceTimersByTimeAsync(0);
  expect(p.fetchImpl.mock.calls.map(([, init]) => init.body)).toHaveLength(1);
});
test("R3 the button drawn again after the close, the first report still under way: off, or it sends nothing", async () => {
  const p = panel();
  p.button("Send report").onPress!();
  p.box.close();
  const again = p.tree().find(({ props }) => /^Send/.test(props.label ?? ""))!.props;
  if (again.disabled !== true) again.onPress!();
  await jest.advanceTimersByTimeAsync(0);
  console.log(`NOTE R3 disabled ${String(again.disabled)} bodies ${JSON.stringify(p.fetchImpl.mock.calls.map(([, init]) => init.body))}`);
  expect(p.fetchImpl).toHaveBeenCalledTimes(1);
});
