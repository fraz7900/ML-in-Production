import type { CallId, MessageId } from "@yaarian/shared";
import * as React from "react";

import { ApiClient, SAFETY_ANSWER_LIMIT_MS } from "../src/api/client";
import { EventBus } from "../src/events/bus";
import { REPORT_THANKS_TEXT, SafetyPanel } from "../src/ui/ReportPanel";
import { ReportWords } from "../src/ui/ReportWords";
import { SafetyOutbox } from "../src/viewmodel/safetyOutbox";
import { FRIEND, jsonResponse } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";
import { confirmBlock, makeGuardClock } from "../test-support/safetyHelpers";
import { deferred } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);

const WORDS = "The first report.";
const CHANGED = "Some more details.";
const TARGETS = {
  chat: { context: "chat" },
  profile: { context: "profile" },
  m1: { context: "chat", messageId: "msg_AAAAAAAAAAAAAAAAAAAAAA" as MessageId },
  m2: { context: "chat", messageId: "msg_BBBBBBBBBBBBBBBBBBBBBB" as MessageId },
  call: { context: "call", callId: "call_AAAAAAAAAAAAAAAAAAAAAA" as CallId },
} as const;
type Place = keyof typeof TARGETS;
const PLACES = ["chat", "profile", "m1", "call"] as const;

interface Props {
  children?: unknown;
  label?: string;
  onPress?: () => void;
  value?: string;
  onChange?: (value: string) => void;
  disabled?: boolean;
  text?: string | null;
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
  const answer = async (index: number, accepted = true) => {
    replies[index]!.resolve(accepted ? new Response(null, { status: 204 }) : jsonResponse({ error: "internal" }, 500));
    await jest.advanceTimersByTimeAsync(0);
  };
  const form = (at: Place) => {
    const target = TARGETS[at];
    const clock = makeGuardClock();
    const mounted = mountShimmed(SafetyPanel, {
      api, outbox: box, target: { ...target, accountId: FRIEND }, now: clock.now, onBlocked: jest.fn(),
      openOnly: "messageId" in target,
      ...(at === "call" ? { blockFailureSeen: () => true } : {}),
    }, { followDeps: true });
    const tree = () => elements(mounted.render());
    const button = (label: string) => tree().find(({ props }) => props.label === label)?.props;
    const press = (label: string) => button(label)!.onPress!();
    const field = () => tree().find(({ type }) => type === ReportWords)?.props;
    if (field() === undefined) press("Report");
    tree();
    clock.pass();
    press("Harassment");
    return {
      button, press, tree, unmount: mounted.unmount, advanceGuard: clock.pass,
      words: () => field()?.value,
      type: (words: string) => field()!.onChange!(words),
    };
  };
  const draft = (at: Place) => {
    const target = TARGETS[at];
    return box.draftFor(FRIEND, `${target.context}\0${"messageId" in target ? target.messageId : ""}`);
  };
  return { box, form, draft, answer, replies, fetchImpl, timeout: () => jest.advanceTimersByTimeAsync(SAFETY_ANSWER_LIMIT_MS) };
}

function sent(at: Place, words = WORDS) {
  const t = world();
  const form = t.form(at);
  form.type(words);
  form.press("Send report");
  expect(t.fetchImpl).toHaveBeenCalledTimes(1);
  return { t, form };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test.each(["before Close", "after Close", "during retry", "retry without Close"] as const)("830: same message retyped %s", async (order) => {
  const { t, form } = sent("m1");
  await t.timeout();
  form.unmount();
  expect(t.box.getSnapshot()[0]?.requests).toHaveLength(1);
  const retrying = order === "during retry" || order === "retry without Close";
  const retry = retrying ? t.box.retry(FRIEND) : undefined;
  const count = retrying ? 2 : 1;
  expect(t.fetchImpl).toHaveBeenCalledTimes(count);
  if (order === "after Close" || order === "during retry") t.box.dismiss(FRIEND);
  const next = t.form("m1");
  next.type(CHANGED);
  next.type(WORDS);
  expect(next.words()).toBe(WORDS);
  if (order === "before Close") t.box.dismiss(FRIEND);

  await t.answer(count - 1);
  await retry;
  expect(t.box.getSnapshot()).toEqual([]);
  const field = next.words();
  next.unmount();
  const reopened = t.form("m1");
  const words = reopened.words();
  if (words === WORDS) reopened.press("Send report");
  expect({ field, fallback: t.box.draft(FRIEND), words, posts: t.fetchImpl.mock.calls.length })
    .toEqual({ field: "", fallback: "", words: "", posts: count });
});

test.each([
  [false, false], [true, false], [false, true], [true, true],
])("831: inherited report (late: %s, replacement: %s)", async (late, replace) => {
  const t = world();
  const source = t.form("m1");
  source.type(WORDS);
  source.unmount();
  const inherited = t.form("m2");
  expect(inherited.words()).toBe(WORDS);
  inherited.press("Send report");
  expect(t.fetchImpl).toHaveBeenCalledTimes(1);
  if (late) await t.timeout();
  inherited.unmount();
  if (replace) {
    const next = t.form("m1");
    next.type(CHANGED);
    next.type(WORDS);
    next.unmount();
  }
  expect(t.box.hasOpenForm()).toBe(false);
  await t.answer(0);
  const reopened = t.form("m2");
  const words = reopened.words();
  if (words === WORDS) reopened.press("Send report");
  expect(t.draft("m1")).toBe(WORDS);
  expect({ words, posts: t.fetchImpl.mock.calls.length }).toEqual({ words: "", posts: 1 });
  expect(t.box.draft(FRIEND)).toBe(replace ? WORDS : "");
});

test.each(PLACES)("R3 %s: second 204 clears identical words typed after the first receipt", async (at) => {
  const { t, form } = sent(at);
  await t.timeout();
  form.press("Send report");
  expect(t.fetchImpl).toHaveBeenCalledTimes(2);
  await t.answer(0);
  form.unmount();
  const next = t.form(at);
  next.type(WORDS);
  expect(next.words()).toBe(WORDS);
  await t.answer(1);
  expect(t.draft(at)).toBe("");
});

async function closeAfterSpace(at: Place) {
  const { t, form } = sent(at);
  await t.timeout();
  form.type(`${WORDS} `);
  form.unmount();
  expect(t.box.getSnapshot()[0]?.requests).toHaveLength(1);
  t.box.dismiss(FRIEND);
  expect(t.box.getSnapshot()).toEqual([]);
  return t;
}

test.each(PLACES)("R4a %s: Close alone preserves the changed draft", async (at) => {
  const t = await closeAfterSpace(at);
  // Close is no receipt, so it leaves the replacement draft in place.
  expect(t.draft(at)).toBe(`${WORDS} `);
});

test.each(PLACES)("R4b %s: a late 204 clears the draft with the added space", async (at) => {
  const t = await closeAfterSpace(at);
  await t.answer(0);
  const reopened = t.form(at);
  const words = reopened.words();
  if (words !== "") reopened.press("Send report");
  expect([words, t.fetchImpl.mock.calls.length]).toEqual(["", 1]);
});

test("837 S1: a report that times out after sign-out leaves no text in the closed outbox", async () => {
  const { t, form } = sent("chat");
  const held = () => JSON.stringify(Object.values(t.box)
    .filter((value): value is Map<unknown, unknown> | Set<unknown> => value instanceof Map || value instanceof Set)
    .map((value) => [...value]));
  expect(held()).toContain(WORDS);
  form.unmount();
  t.box.close();
  expect(held()).not.toContain(WORDS);
  await t.timeout();
  await t.answer(0);
  expect(held()).not.toContain(WORDS);
});

test("838 I1: a receipt clears the fallback that the sending form inherited", async () => {
  const t = world();
  const profile = t.form("profile");
  profile.type(WORDS);
  profile.unmount();
  const inherited = t.form("m1");
  expect(inherited.words()).toBe(WORDS);
  inherited.press("Send report");
  expect(t.fetchImpl).toHaveBeenCalledTimes(1);
  await t.timeout();
  await t.answer(0);
  expect([t.draft("m1"), t.box.draft(FRIEND), t.draft("profile")]).toEqual(["", "", WORDS]);
});

test("838 X1: an on-time call report is thanked by its open form exactly once", async () => {
  const { t, form } = sent("call", "");
  const queueThanks = jest.spyOn(t.box, "queueThanks");
  await t.answer(0);
  expect(form.tree().filter(({ props }) => props.text === REPORT_THANKS_TEXT)).toHaveLength(1);
  expect(queueThanks).not.toHaveBeenCalled();
  expect(t.box.getWaitingThanks()).toBeNull();
});

test("838 L4: after a late receipt, retyping the sent words does not enable another send", async () => {
  const { t, form } = sent("chat");
  await t.timeout();
  form.type(CHANGED);
  expect(form.words()).toBe(CHANGED);
  await t.answer(0);
  expect(form.button("Send report")?.disabled).toBe(false);
  form.type(WORDS);
  expect(form.button("Send report")?.disabled).toBe(true);
  form.press("Send report");
  expect(t.fetchImpl).toHaveBeenCalledTimes(1);
});

describe.each(["report", "block"] as const)("846: %s retry", (kind) => {
  test.each(["500", "400", "no answer", "204", "204 after timeout"] as const)(
    "leaves the closed outbox empty after %s",
    async (outcome) => {
      const t = world();
      const form = t.form("chat");
      if (kind === "report") {
        form.type(WORDS);
        form.press("Send report");
      } else {
        form.advanceGuard();
        await confirmBlock(form.press, form.advanceGuard);
      }
      expect(t.fetchImpl).toHaveBeenCalledTimes(1);
      await t.timeout();
      form.unmount();
      expect(t.box.getSnapshot()[0]?.requests.map((request) => request.kind)).toEqual([kind]);

      const retry = t.box.retry(FRIEND);
      expect(t.fetchImpl).toHaveBeenCalledTimes(2);
      const held = () => Object.fromEntries(Object.entries(t.box)
        .filter((entry): entry is [string, Map<unknown, unknown> | Set<unknown>] =>
          (entry[1] instanceof Map || entry[1] instanceof Set) && entry[1].size > 0)
        .map(([name, entries]) => [name, [...entries]]));
      expect(held()).toHaveProperty("written");
      if (kind === "report") expect(JSON.stringify(held())).toContain(WORDS);
      t.box.close();
      expect(held()).toEqual({});

      if (outcome === "500" || outcome === "400") {
        const status = Number(outcome);
        t.replies[1]!.resolve(jsonResponse({ error: status === 400 ? "invalid_request" : "internal" }, status));
      } else if (outcome === "204") {
        await t.answer(1);
      } else {
        await t.timeout();
      }
      await retry;
      expect(held()).toEqual({});
      expect(t.box.getSnapshot()).toEqual([]);
      expect(t.box.getWaitingThanks()).toBeNull();

      if (outcome === "204 after timeout") {
        await t.answer(1);
        expect(held()).toEqual({});
        expect(t.box.getSnapshot()).toEqual([]);
        expect(t.box.getWaitingThanks()).toBeNull();
      }
    },
  );
});

test("847 N3: a receipt clears the sending message's draft while another message shows the inherited words", async () => {
  const { t, form } = sent("m1");
  await t.timeout();
  form.unmount();
  const other = t.form("m2");
  expect(other.words()).toBe(WORDS);

  await t.answer(0);
  expect([other.words(), t.draft("m1")]).toEqual([WORDS, ""]);
  other.unmount();
});

test("847 N6: a receipt leaves newer unsent words available to the form that inherited the draft", async () => {
  const t = world();
  const profile = t.form("profile");
  profile.type(WORDS);
  profile.unmount();
  const message = t.form("m1");
  expect(message.words()).toBe(WORDS);
  message.press("Send report");
  expect(t.fetchImpl).toHaveBeenCalledTimes(1);
  await t.timeout();
  message.unmount();

  const updated = t.form("profile");
  updated.type(CHANGED);
  updated.unmount();
  expect(t.draft("m1")).toBe(CHANGED);
  await t.answer(0);
  expect([t.draft("m1"), t.draft("profile"), t.box.draft(FRIEND)]).toEqual([CHANGED, CHANGED, CHANGED]);
});
