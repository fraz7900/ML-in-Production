/**
 * T-033 S3f, D-466: one report of the session at a time, and a failed one is held until it has arrived or the person
 * closes it (F-T-033-821, 841, 842; they replace the overlapping cases of 723 and 783).
 */
import type { AccountId, MessageId } from "@yaarian/shared";
import * as React from "react";
import { AccessibilityInfo, AppState, ScrollView } from "react-native";

import { ApiClient, SAFETY_ANSWER_LIMIT_MS } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { Button, Notice } from "../src/ui/kit";
import { makeGuardClock } from "../test-support/safetyHelpers";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { SafetyNotices } from "../src/ui/SafetyNotices";
import { errorText } from "../src/viewmodel/errorText";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { FRIEND } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { deferred } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);

jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
afterEach(() => void jest.useRealTimers());

const SAM = FRIEND as AccountId;
const OFFLINE = errorText("network");
const THANKS = "Thanks, we received your report.";
const UNSENT = "Your report about Sam may not have been sent. Try again.";

type Found = React.ReactElement<Record<string, unknown>>;
function find(node: unknown, match: (element: Found) => boolean): Found[] {
  if (Array.isArray(node)) return node.flatMap((child) => find(child, match));
  if (!React.isValidElement(node)) return [];
  const element = node as Found;
  return [...(match(element) ? [element] : []), ...Object.values(element.props).flatMap((value) => find(value, match))];
}
const byLabel = (tree: unknown, ...labels: string[]) => find(tree, (element) => labels.includes(element.props.label as string))[0];
const press = (tree: unknown, label: string) => (byLabel(tree, label)!.props.onPress as () => void)();

function world(client?: ApiClient) {
  const sent: { input: unknown; reply: ReturnType<typeof deferred<void>> }[] = [];
  const request = (input: unknown) => {
    const reply = deferred<void>();
    sent.push({ input, reply });
    return reply.promise;
  };
  const api = client ?? ({ block: request, report: request } as never as ApiClient);
  const scope = new SessionScope({ api, bus: new EventBus() });
  const outbox = safetyOutboxFor(scope)!;
  const panel = (context: "chat" | "profile" = "chat", messageId?: string) => {
    const clock = makeGuardClock();
    const target = { accountId: SAM, context, ...(messageId === undefined ? {} : { messageId: messageId as MessageId }) };
    const props = { api, target, name: "Sam", outbox, onBlocked: jest.fn(), now: clock.now };
    const mounted = mountShimmed(SafetyPanel, props);
    const render = () => mounted.render();
    const send = () => byLabel(render(), "Send report", "Sending…");
    return {
      /** ChatScreen hands over another target when another message is picked. */
      pickMessage: (id: string) => void (props.target = { ...target, messageId: id as MessageId }),
      render,
      send,
      report: (category = "Harassment") => {
        if (send() === undefined) {
          press(render(), "Report");
          render();
          clock.pass();
        }
        press(render(), category);
        (send()!.props.onPress as () => void)();
      },
      lines: () => find(render(), (element) => element.type === Notice).map((element) => element.props.text),
      block: () => {
        press(render(), "Block");
        render();
        clock.pass();
        press(render(), "Block");
      },
      leave: mounted.unmount,
    };
  };
  const drawn = mountShimmed(SafetyNotices, { outbox });
  const box = () => drawn.render() as Found;
  const boxText = () => find(box(), (element) => element.props.accessibilityLiveRegion === "polite")[0]!.props.children;
  const more = () => JSON.stringify(find(box(), (element) => element.type === ScrollView)[0]!.props.children).match(/and \d+ more/)?.[0];
  const fail = async (index: number) => {
    sent[index]!.reply.reject(new ApiError("network", 0));
    await flush();
  };
  const succeed = async (index: number) => {
    sent[index]!.reply.resolve();
    await flush();
  };
  const held = () => outbox.getSnapshot().flatMap((person) => person.requests);
  const keep = (category: "harassment" | "hate") => outbox.keep({ kind: "report", report: { targetAccountId: SAM, context: "chat", category } }, "Sam");
  return { scope, outbox, sent, panel, box, boxText, more, keep, fail, succeed, held };
}

test("chat, then profile: while a report is on its way every button says Sending… and sends nothing; a Block goes", async () => {
  const w = world();
  const chat = w.panel("chat");
  chat.report();
  expect(chat.send()!.props).toMatchObject({ label: "Sending…", disabled: true, busy: true });
  chat.leave();
  const profile = w.panel("profile");
  profile.report("Hate");
  expect(profile.send()!.props).toMatchObject({ label: "Sending…", disabled: true });
  profile.block();
  expect(w.sent).toHaveLength(2); // the report and the Block
  press(profile.render(), "Report"); // the form can still be closed
  expect(profile.send()).toBeUndefined();
  await w.succeed(0);
  press(profile.render(), "Report");
  expect(profile.send()!.props).toMatchObject({ label: "Send report", disabled: false, busy: false });
});

test("a screen reader is told that the button is busy", () => {
  const drawn = Button({ label: "Sending…", onPress: jest.fn(), disabled: true, busy: true }) as Found;
  expect(drawn.props.accessibilityState).toEqual({ disabled: true, busy: true });
});

test("821, 841 sending another report does not make a failed one vanish: the box has both and shows each", async () => {
  const w = world();
  const chat = w.panel();
  chat.report("Harassment");
  await w.fail(0);
  expect(chat.lines()).toEqual([null, OFFLINE]);
  chat.report("Someone under 18");
  expect(w.boxText()).toBe(UNSENT); // the first left the panel's line for the box
  await w.fail(1);
  chat.report("Hate");
  await w.succeed(2);
  expect(chat.lines()).toEqual([null, THANKS]);
  chat.leave();
  expect(w.held()).toHaveLength(2);
  // A newer report from the same chat has been sent since: the older ones are said to be earlier versions (F-T-053-43).
  const earlier = "Your report about Sam was sent. An earlier version may not have been sent. Try again.";
  expect([w.boxText(), w.more()]).toEqual([earlier, "and 1 more"]);
  press(w.box(), "Close");
  expect(w.held()).toEqual([{ kind: "report", report: w.sent[0]!.input }]);
  expect([w.boxText(), w.more()]).toEqual([earlier, undefined]);
});

test("Try again beside an open form: one report at a time both ways, and a Block in the box is not held up", async () => {
  const w = world();
  const chat = w.panel();
  chat.report("Harassment");
  await w.fail(0);
  chat.report("Hate"); // on its way, with the first one in the box
  expect(byLabel(w.box(), "Try again")!.props.disabled).toBe(true);
  press(w.box(), "Try again");
  expect(w.sent).toHaveLength(2);
  w.outbox.keep({ kind: "block", accountId: SAM }, "Sam");
  expect(byLabel(w.box(), "Try again")!.props.disabled).toBe(false);
  press(w.box(), "Try again");
  expect(w.sent.map((item) => item.input)[2]).toEqual({ accountId: SAM });
  await w.succeed(2);
  await w.succeed(1);
  press(w.box(), "Try again");
  expect(chat.send()).toBeUndefined(); // the form closed with the thanks
  press(chat.render(), "Report");
  expect(chat.send()!.props.label).toBe("Sending…");
  await w.succeed(3);
  expect(chat.send()!.props.label).toBe("Send report");
  expect(w.held()).toEqual([]);
});

// Going to the background changes nothing here: neither the button nor the box watches the app's state.
test("in the background: the button is freed by the answer or the limit alone, and the failure is held", async () => {
  const watched = jest.spyOn(AppState, "addEventListener");
  const w = world();
  const chat = w.panel();
  chat.report();
  expect(chat.send()!.props.label).toBe("Sending…");
  await w.fail(0);
  expect(chat.send()!.props.label).toBe("Send report");
  chat.leave();
  expect(w.held()).toHaveLength(1);
  expect(watched).not.toHaveBeenCalled();
});

test("after 30 seconds the button is free; a late success takes its own failure away and no other", async () => {
  jest.useFakeTimers();
  const replies: ReturnType<typeof deferred<Response>>[] = [];
  const fetch = () => {
    const reply = deferred<Response>();
    replies.push(reply);
    return reply.promise;
  };
  const w = world(new ApiClient({ baseUrl: "https://x.example.test", fetchImpl: fetch as never, getToken: () => "t" }));
  const chat = w.panel();
  chat.report("Harassment");
  await jest.advanceTimersByTimeAsync(SAFETY_ANSWER_LIMIT_MS - 1);
  expect(chat.send()!.props.label).toBe("Sending…");
  await jest.advanceTimersByTimeAsync(1);
  expect(chat.send()!.props.label).toBe("Send report");
  chat.report("Hate");
  await jest.advanceTimersByTimeAsync(SAFETY_ANSWER_LIMIT_MS);
  chat.leave();
  expect(w.held()).toHaveLength(2);
  replies[0]!.resolve(new Response(null, { status: 204 }));
  await jest.advanceTimersByTimeAsync(0);
  expect(w.held()).toMatchObject([{ report: { category: "hate" } }]);
});

test("sign-out during a report: nothing is held, and the next session's button is free", async () => {
  const w = world();
  const chat = w.panel();
  chat.report();
  await w.scope.drain();
  chat.leave();
  await w.fail(0);
  expect(w.held()).toEqual([]);
  const next = world().panel();
  press(next.render(), "Report");
  expect(next.send()!.props.label).toBe("Send report");
});

test("861 a Block on its way in the box does not grey out Try again for a report", async () => {
  const w = world();
  w.keep("harassment");
  w.keep("hate");
  w.outbox.keep({ kind: "block", accountId: SAM }, "Sam");
  press(w.box(), "Try again"); // the Block and the newest report
  await w.succeed(1); // the report arrives, the Block hangs
  expect(byLabel(w.box(), "Try again")!.props.disabled).toBe(false);
  press(w.box(), "Try again");
  expect(w.sent[2]!.input).toMatchObject({ category: "harassment" });
  expect(byLabel(w.box(), "Try again")!.props.disabled).toBe(true); // now both are on their way
});

test.each(["reason", "message"])("862 another %s picked while sending: the thanks leaves the form open", async (changed) => {
  const w = world();
  const chat = w.panel("chat", "msg_AAAAAAAAAAAAAAAAAAAAAA");
  chat.report();
  if (changed === "reason") press(chat.render(), "Hate");
  else chat.pickMessage("msg_BBBBBBBBBBBBBBBBBBBBBB");
  chat.render();
  await w.succeed(0);
  // 626 / 579: another reason in the same form still shows thanks; another message gets none.
  expect(chat.lines()).toEqual([null, changed === "reason" ? THANKS : null]);
  expect(chat.send()!.props).toMatchObject({ label: "Send report", disabled: false });
});

// The shim reads anew at every render, so only this sees that the screens are told (in the app they would stay grey).
test("863 the screens are told that the place is taken, and that it is free again", async () => {
  const w = world();
  const told: boolean[] = [];
  w.outbox.subscribe(() => told.push(w.outbox.getReportOnWay()));
  w.panel().report();
  expect(told.at(-1)).toBe(true);
  await w.succeed(0);
  expect(told.at(-1)).toBe(false);
});

test("864 a report closed in the box does not come back after Back, also if the panel says it", async () => {
  const w = world();
  const chat = w.panel();
  chat.report("Harassment");
  await w.fail(0);
  chat.report("Hate"); // the first failure goes to the box
  await w.succeed(1);
  chat.report("Harassment");
  await w.fail(2); // now the line and the box both say it
  press(w.box(), "Close");
  chat.leave();
  expect(w.held()).toEqual([]);
});

test("865 a report whose retry was refused goes behind the others", async () => {
  const w = world();
  w.keep("harassment");
  w.keep("hate");
  for (const index of [0, 1, 2]) {
    press(w.box(), "Try again");
    await w.fail(index);
  }
  expect(w.sent.map((item) => (item.input as { category: string }).category)).toEqual(["hate", "harassment", "hate"]);
  expect(w.held()).toHaveLength(2);
});
