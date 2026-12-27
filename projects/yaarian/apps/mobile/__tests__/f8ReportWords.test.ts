import * as React from "react";

import { ApiClient, SAFETY_ANSWER_LIMIT_MS } from "../src/api/client";
import { EventBus } from "../src/events/bus";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { ReportWords } from "../src/ui/ReportWords";
import { SafetyOutbox, type SafetyRequest } from "../src/viewmodel/safetyOutbox";
import { FRIEND, jsonResponse } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";
import { makeGuardClock } from "../test-support/safetyHelpers";
import { deferred } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);

const WORDS = "The first report.";
const CHANGED = "Some more details.";
const CHAT = "chat\0";

interface Props {
  children?: unknown;
  label?: string;
  onPress?: () => void;
  value?: string;
  onChange?: (value: string) => void;
  disabled?: boolean;
}

function elements(node: unknown): React.ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement<Props>(node)) return [];
  return [node, ...elements(node.props.children)];
}

function world() {
  const replies: ReturnType<typeof deferred<Response>>[] = [];
  const fetchImpl = jest.fn<Promise<Response>, Parameters<typeof fetch>>(() => {
    const reply = deferred<Response>();
    replies.push(reply);
    return reply.promise;
  });
  const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => "token", fetchImpl });
  const box = new SafetyOutbox(api, new EventBus());
  const flush = () => jest.advanceTimersByTimeAsync(0);
  const accept = async (index: number) => {
    replies[index]!.resolve(new Response(null, { status: 204 }));
    await flush();
  };
  const refuse = async (index: number) => {
    replies[index]!.resolve(jsonResponse({ error: "invalid_request" }, 400));
    await flush();
  };
  const form = (context: "chat" | "call" = "chat") => {
    const clock = makeGuardClock();
    const mounted = mountShimmed(SafetyPanel, {
      api, outbox: box, target: { context, accountId: FRIEND }, now: clock.now, onBlocked: jest.fn(),
      ...(context === "call" ? {
        blockFailureSeen: () => true,
        blockPeer: async () => {
          await api.block({ accountId: FRIEND });
          return "ok" as const;
        },
      } : {}),
    });
    const tree = () => elements(mounted.render());
    const button = (label: string) => tree().find(({ props }) => props.label === label)!.props;
    const press = (label: string) => button(label).onPress!();
    const field = () => tree().find(({ type }) => type === ReportWords)!.props;
    const open = () => {
      press("Report");
      tree();
      clock.pass();
      press("Harassment");
    };
    return { open, press, button, field, unmount: mounted.unmount };
  };
  return { box, fetchImpl, accept, refuse, form };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test("761: a late success leaves edited words ready to send", async () => {
  const t = world();
  const form = t.form();
  form.open();
  form.field().onChange!(WORDS);
  form.press("Send report");
  expect(t.fetchImpl).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(SAFETY_ANSWER_LIMIT_MS);
  expect(form.button("Send report").disabled).toBe(false);
  form.field().onChange!(CHANGED);
  form.field();
  await t.accept(0);

  expect(form.field().value).toBe(CHANGED);
  expect(form.button("Send report").disabled).toBe(false);
  form.press("Send report");
  expect(t.fetchImpl).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(t.fetchImpl.mock.calls[1]![1]?.body))).toMatchObject({ text: CHANGED });
  await t.accept(1);
});

test.each([false, true])("761: unchanged words are cleared and cannot be sent twice (reopened: %s)", async (reopened) => {
  const t = world();
  let form = t.form();
  form.open();
  form.field().onChange!(WORDS);
  form.press("Send report");
  await jest.advanceTimersByTimeAsync(SAFETY_ANSWER_LIMIT_MS);
  if (reopened) {
    form.unmount();
    form = t.form();
    form.open();
    expect(form.field().value).toBe(WORDS);
  }
  await t.accept(0);
  if (!reopened) form.open();

  expect(form.field().value).toBe("");
  expect(form.button("Send report").disabled).toBe(true);
  form.press("Send report");
  expect(t.fetchImpl).toHaveBeenCalledTimes(1);
});

test("817: a call report answered after the form leaves queues one thanks", async () => {
  const t = world();
  const form = t.form("call");
  form.open();
  form.press("Send report");
  expect(t.fetchImpl).toHaveBeenCalledTimes(1);
  expect(t.box.getWaitingThanks()).toBeNull();
  form.unmount();
  await t.accept(0);
  expect(t.box.getWaitingThanks()).toEqual({ id: 1, said: false });
});

test("817: a Block answered after the call form leaves is still treated as seen", async () => {
  const t = world();
  const form = t.form("call");
  const received = jest.fn();
  t.box.onSent(received);
  form.press("Block");
  expect(t.fetchImpl).toHaveBeenCalledTimes(1);
  form.unmount();
  await t.accept(0);
  expect(received.mock.calls).toEqual([[{ kind: "block", accountId: FRIEND }, false]]);
  expect(t.box.getWaitingThanks()).toBeNull();
});

test.each(["late success", "Close"] as const)("732/743: %s preserves another form's identical fallback draft", async (end) => {
  const t = world();
  const form = t.form();
  form.open();
  form.field().onChange!(WORDS);
  form.press("Send report");
  expect(t.fetchImpl).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(SAFETY_ANSWER_LIMIT_MS);
  form.unmount();
  expect(t.box.getSnapshot()[0]?.requests).toHaveLength(1);
  t.box.setDraftFor(FRIEND, "profile\0", WORDS);

  if (end === "late success") await t.accept(0);
  else t.box.dismiss(FRIEND);

  expect(t.box.getSnapshot()).toEqual([]);
  expect(t.box.draftFor(FRIEND, CHAT)).toBe("");
  expect(t.box.draftFor(FRIEND, "profile\0")).toBe(WORDS);
  expect(t.box.draft(FRIEND)).toBe(WORDS);
});

test("743: a late success clears identical words retyped in its own form and prevents resending", async () => {
  const t = world();
  const form = t.form();
  form.open();
  form.field().onChange!(WORDS);
  form.press("Send report");
  expect(t.fetchImpl).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(SAFETY_ANSWER_LIMIT_MS);
  form.field().onChange!("");
  form.field().onChange!(WORDS);
  expect(form.field().value).toBe(WORDS);
  await t.accept(0);
  form.open();
  expect(form.field().value).toBe("");
  expect(form.button("Send report").disabled).toBe(true);
  form.press("Send report");
  expect(t.fetchImpl).toHaveBeenCalledTimes(1);
  expect(t.box.draft(FRIEND)).toBe("");
});

test("743: Try again clears the refused report's draft and keeps another form's equal words", async () => {
  const t = world();
  const form = t.form();
  form.open();
  form.field().onChange!(WORDS);
  form.press("Send report");
  await t.refuse(0);
  form.unmount();
  expect(t.box.getSnapshot()[0]?.requests).toHaveLength(1);
  t.box.setDraftFor(FRIEND, "profile\0", WORDS);

  const retry = t.box.retry(FRIEND);
  expect(t.fetchImpl).toHaveBeenCalledTimes(2);
  await t.accept(1);
  await retry;
  expect(t.box.getSnapshot()).toEqual([]);
  expect(t.box.draftFor(FRIEND, CHAT)).toBe("");
  expect(t.box.draftFor(FRIEND, "profile\0")).toBe(WORDS);
  expect(t.box.draft(FRIEND)).toBe(WORDS);
});

function heldWords(box: SafetyOutbox): string {
  const collections = Object.values(box).filter((value): value is Map<unknown, unknown> | Set<unknown> =>
    value instanceof Map || value instanceof Set,
  );
  return JSON.stringify(collections.map((value) => [...value]));
}

test("743: a superseded refusal drops its submitted draft record", async () => {
  const t = world();
  const form = t.form();
  form.open();
  form.field().onChange!(WORDS);
  form.press("Send report");
  await t.refuse(0);
  form.unmount();
  expect(t.box.getSnapshot()[0]?.requests).toHaveLength(1);

  const replacement = t.form();
  replacement.open();
  replacement.field().onChange!(CHANGED);
  replacement.press("Send report");
  await t.accept(1);
  expect(t.box.getSnapshot()).toEqual([]);
  expect(heldWords(t.box)).not.toContain(WORDS);
});

test("743: closing the session clears submitted draft records", () => {
  const t = world();
  const form = t.form();
  form.open();
  form.field().onChange!(WORDS);
  form.press("Send report");
  expect(heldWords(t.box)).toContain(WORDS);
  t.box.close();
  expect(heldWords(t.box)).not.toContain(WORDS);
});

const receipt: SafetyRequest = {
  kind: "report", report: { targetAccountId: FRIEND, context: "profile", category: "harassment" },
};

test("818 (U1): an unseen Block leaves the waiting report thanks alone", () => {
  const { box } = world();
  box.sent(receipt, true);
  const waiting = box.getWaitingThanks();
  expect(waiting).toEqual({ id: 1, said: false });
  box.sent({ kind: "block", accountId: FRIEND }, true);
  expect(box.getWaitingThanks()).toBe(waiting);
});

test("819 (U2): a nested receipt restores the enclosing receipt's claim", () => {
  const { box } = world();
  const inner: SafetyRequest = { kind: "report", report: { ...receipt.report, category: "hate" } };
  const visited: SafetyRequest[] = [];
  box.onSent((request) => {
    visited.push(request);
    if (request !== receipt) return;
    expect(box.claimThanks()).toBe(true);
    box.sent(inner);
    expect(box.claimThanks()).toBe(false);
  });
  box.sent(receipt, true);
  expect(visited).toEqual([receipt, inner]);
  expect(box.getWaitingThanks()).toBeNull();
});
