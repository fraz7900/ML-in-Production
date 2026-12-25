// T-053 S9d: the keyboard and the buttons of a call's screen that has just come, and words that have arrived.
import type { AccountId } from "@yaarian/shared";
import * as React from "react";
import { AccessibilityInfo, Keyboard, TextInput } from "react-native";

import { ApiError } from "../src/api/errors";
import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { ReportWords } from "../src/ui/ReportWords";
import { SafetyOutbox, unsentText } from "../src/viewmodel/safetyOutbox";
import { FakeClock, incoming, ringing, settle } from "../test-support/callFakes";
import { FRIEND, ME } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));

const WORDS = "They said something to me.";

interface Props { children?: unknown; label?: string; text?: string | null; onPress?: () => void; onChangeText?: (words: string) => void }
interface Element { type: unknown; props: Props }
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const { type } = node;
  const props = node.props as Props;
  if (type === ReportWords) return elements((type as (p: unknown) => unknown)(props));
  return [{ type, props }, ...elements(props.children)];
}

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe("the keyboard closes whenever a call's screen comes (96)", () => {
  it("whatever was open: the call's own layer closes it, also for the next call", () => {
    const dismiss = jest.spyOn(Keyboard, "dismiss").mockImplementation(() => undefined);
    const clock = new FakeClock();
    const scope = new SessionScope({ api: { block: jest.fn(), report: jest.fn() } as never, bus: new EventBus() });
    const options = { selfId: ME, environment: "test" as const, now: clock.now, setTimer: clock.setTimer };
    const { controller } = callRuntimeFor(scope, options)!;
    // Mounted long before the ring, as in the app: nothing under it has to change.
    mountShimmed(CallLayer, { scope, api: scope.api, friends: [], ...options }).render();
    expect(dismiss).not.toHaveBeenCalled();
    scope.bus.publish(ringing(incoming(clock)));
    expect(dismiss).toHaveBeenCalledTimes(1);
    // The person types on this call's screen: the call going on does not close their keyboard.
    controller.hangUp(controller.snapshot().gen, controller.snapshot().callId);
    expect(dismiss).toHaveBeenCalledTimes(1);
  });
});

describe("words that have arrived are not sent again (62)", () => {
  it("the first sending arrives late while the second fails: nothing says that it was not sent", async () => {
    const late = new Set<(request: unknown) => void>();
    let failSecond: (error: unknown) => void = () => undefined;
    const network = () => new ApiError("network", 0);
    const report = jest.fn<Promise<void>, [unknown]>()
      .mockRejectedValueOnce(network())
      .mockImplementationOnce(() => new Promise<void>((_, reject) => (failSecond = reject)));
    const outbox = new SafetyOutbox({ report, block: jest.fn(), lateSuccess: late } as never, new EventBus());
    const mount = mountShimmed(SafetyPanel, {
      api: { report } as never, target: { accountId: FRIEND as AccountId, context: "chat" as const }, onBlocked: jest.fn(), outbox,
    });
    const tree = () => elements(mount.render());
    const press = (label: string) => tree().find(({ props }) => props.label === label)!.props.onPress!();
    press("Report");
    press("Harassment");
    tree().find(({ type }) => type === TextInput)!.props.onChangeText!(WORDS);
    press("Send report");
    await settle();
    press("Send report");
    for (const listener of late) listener({ kind: "report", report: report.mock.calls[0]![0] });
    failSecond(network());
    await settle();
    expect(tree().map(({ props }) => props.text)).toContain("Thanks, we received your report.");
    mount.unmount();
    expect(outbox.getSnapshot().map(unsentText)).toEqual([]);
  });
});
