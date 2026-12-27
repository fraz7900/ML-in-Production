import * as React from "react";

import { ApiClient, SAFETY_ANSWER_LIMIT_MS } from "../src/api/client";
import { EventBus } from "../src/events/bus";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { ReportWords } from "../src/ui/ReportWords";
import { SafetyOutbox } from "../src/viewmodel/safetyOutbox";
import { FRIEND } from "../test-support/fixtures";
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
  const fetchImpl = jest.fn((_url: string, _init?: RequestInit) => {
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
  const form = (context: "chat" | "call" = "chat") => {
    const clock = makeGuardClock();
    const mounted = mountShimmed(SafetyPanel, {
      api, outbox: box, target: { context, accountId: FRIEND }, now: clock.now, onBlocked: jest.fn(),
      ...(context === "call" ? { blockFailureSeen: () => true } : {}),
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
  return { box, fetchImpl, flush, accept, form };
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
