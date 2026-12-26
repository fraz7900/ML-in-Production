import { mount } from "../test-support/realApp/mount"; // first: it settles which React the rest gets
import * as React from "react";

import type { ApiClient } from "../src/api/client";
import { connectEvents } from "../src/events/eventSocket";
import { REPORT_THANKS_TEXT, SafetyPanel } from "../src/ui/ReportPanel";
import { CALL_TAP_GUARD_MS } from "../src/ui/useCallArrival";
import { FRIEND, ME } from "../test-support/fixtures";

const flush = async (app: ReturnType<typeof mount>, ms = 50) => {
  await app.pass(ms);
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("T-048 A7k: Block asks once (576)", () => {
  it("opens confirmation before blocking on a profile, guards the red button for 500 ms, and supports Go back", async () => {
    const block = jest.fn(async () => undefined);
    const onBlocked = jest.fn();
    const app = mount(
      React.createElement(SafetyPanel, {
        api: { block, report: jest.fn() } as unknown as ApiClient,
        target: { accountId: FRIEND, context: "profile" },
        name: "calm_fox",
        onBlocked,
      }),
    );
    await flush(app);
    app.find('button "Block"', ({ props }) => props.label === "Block").props.onPress?.();
    await flush(app);

    // Must not block on first tap.
    expect(block).not.toHaveBeenCalled();
    expect(app.text()).toContain("Block calm_fox?");
    expect(app.text()).toContain("You won't see or reach each other any more. You can't undo this.");

    // Go back is first and cancels without blocking.
    const buttons = app.drawn().filter((one) => typeof one.props.onPress === "function" && one.props.label !== undefined);
    expect(buttons[0]?.props.label).toBe("Go back");
    expect(buttons[1]?.props.label).toBe("Block");
    expect(buttons[1]?.props.kind).toBe("danger");

    // A tap inside the 500 ms guard does nothing.
    buttons[1]?.props.onPressIn?.();
    buttons[1]?.props.onPress?.();
    await flush(app);
    expect(block).not.toHaveBeenCalled();

    // Go back closes the question.
    buttons[0]?.props.onPress?.();
    await flush(app);
    expect(app.text()).not.toContain("Block calm_fox?");

    // Open again, wait past the guard, then confirm.
    app.find('button "Block"', ({ props }) => props.label === "Block").props.onPress?.();
    await flush(app, CALL_TAP_GUARD_MS + 10);
    const confirmBtn = app.find('red button "Block"', ({ props }) => props.label === "Block" && props.kind === "danger");
    confirmBtn.props.onPressIn?.();
    confirmBtn.props.onPress?.();
    await flush(app);
    expect(block).toHaveBeenCalledTimes(1);
    app.unmount();
  });

  it("blocks at one tap during a call without asking", async () => {
    const block = jest.fn(async () => undefined);
    const onBlocked = jest.fn();
    const app = mount(
      React.createElement(SafetyPanel, {
        api: { block, report: jest.fn() } as unknown as ApiClient,
        target: { accountId: FRIEND, context: "call" },
        name: "calm_fox",
        onBlocked,
      }),
    );
    await flush(app);
    app.find('button "Block"', ({ props }) => props.label === "Block").props.onPress?.();
    await flush(app);
    expect(block).toHaveBeenCalledTimes(1);
    expect(app.text()).not.toContain("Block calm_fox?");
    app.unmount();
  });
});

describe("T-048 A7k: report form guard and answer binding (576, 577, 578, 579)", () => {
  it("guards Send report and Block for 500 ms after the report form opens", async () => {
    const report = jest.fn(async () => undefined);
    const block = jest.fn(async () => undefined);
    const app = mount(
      React.createElement(SafetyPanel, {
        api: { block, report } as unknown as ApiClient,
        target: { accountId: FRIEND, context: "chat" },
        name: "calm_fox",
        onBlocked: jest.fn(),
      }),
    );
    await flush(app);
    app.find('button "Report"', ({ props }) => props.label === "Report").props.onPress?.();
    await flush(app);

    // Choose a category immediately and try to send inside the guard.
    app.find('chip "Harassment"', ({ props }) => props.label === "Harassment").props.onPress?.();
    await flush(app);
    const sendBtn = app.find('button "Send report"', ({ props }) => props.label === "Send report");
    sendBtn.props.onPressIn?.();
    sendBtn.props.onPress?.();
    await flush(app);
    expect(report).not.toHaveBeenCalled();

    // Block inside the guard does not even open the question.
    const blockBtn = app.find('button "Block"', ({ props }) => props.label === "Block");
    blockBtn.props.onPressIn?.();
    blockBtn.props.onPress?.();
    await flush(app);
    expect(app.text()).not.toContain("Block calm_fox?");

    // After the guard, Send report works.
    await flush(app, CALL_TAP_GUARD_MS + 10);
    const sendBtnAfter = app.find('button "Send report"', ({ props }) => props.label === "Send report");
    sendBtnAfter.props.onPressIn?.();
    sendBtnAfter.props.onPress?.();
    await flush(app);
    expect(report).toHaveBeenCalledTimes(1);
    expect(app.text()).toContain(REPORT_THANKS_TEXT);
    app.unmount();
  });

  it("disables Send report after thanks until something new is chosen, and ignores an earlier message's answer", async () => {
    const held = deferred<void>();
    const report = jest.fn(() => held.promise);
    const msgA = "msg_AAAAAAAAAAAAAAAAAAAAAA" as never;
    const msgB = "msg_BBBBBBBBBBBBBBBBBBBBBB" as never;
    let setMsg!: (id: never) => void;
    function Host() {
      const [messageId, set] = React.useState(msgA);
      setMsg = set;
      return React.createElement(SafetyPanel, {
        api: { block: jest.fn(), report } as unknown as ApiClient,
        target: { accountId: FRIEND, context: "chat", messageId },
        name: "calm_fox",
        onBlocked: jest.fn(),
        openOnly: true,
      });
    }
    const app = mount(React.createElement(Host));
    await flush(app, CALL_TAP_GUARD_MS + 10);
    app.find('chip "Harassment"', ({ props }) => props.label === "Harassment").props.onPress?.();
    await flush(app);
    const sendBtn = app.find('button "Send report"', ({ props }) => props.label === "Send report");
    sendBtn.props.onPressIn?.();
    sendBtn.props.onPress?.();
    await flush(app);

    // Switch to message B while message A's report is still in flight.
    setMsg(msgB);
    await flush(app);
    held.resolve(undefined);
    await flush(app);
    expect(app.text()).not.toContain(REPORT_THANKS_TEXT);

    // Now send for message B and confirm Send report disables after thanks.
    const report2 = jest.fn(async () => undefined);
    const app2 = mount(
      React.createElement(SafetyPanel, {
        api: { block: jest.fn(), report: report2 } as unknown as ApiClient,
        target: { accountId: ME, context: "profile" },
        name: "calm_fox",
        onBlocked: jest.fn(),
        openOnly: true,
      }),
    );
    await flush(app2, CALL_TAP_GUARD_MS + 10);
    app2.find('chip "Harassment"', ({ props }) => props.label === "Harassment").props.onPress?.();
    await flush(app2);
    const btn = app2.find('button "Send report"', ({ props }) => props.label === "Send report");
    btn.props.onPressIn?.();
    btn.props.onPress?.();
    await flush(app2);
    expect(report2).toHaveBeenCalledTimes(1);
    expect(app2.find('button "Send report"', ({ props }) => props.label === "Send report").props.disabled).toBe(true);
    app2.unmount();
    app.unmount();
  });
});

describe("T-048 A7k: reconnect wait uses elapsed clock (561)", () => {
  it("is not hurried when Date.now() jumps forward before foreground", async () => {
    const sockets: { onopen?: () => void; onclose?: () => void; close: () => void }[] = [];
    const orig = (globalThis as { WebSocket: unknown }).WebSocket;
    (globalThis as { WebSocket: unknown }).WebSocket = class {
      onopen?: () => void;
      onclose?: () => void;
      constructor() { sockets.push(this); }
      close() {}
    };
    let fakeWall = 1_700_000_000_000;
    let onFg: (() => void) | undefined;
    jest.spyOn(Date, "now").mockImplementation(() => fakeWall);
    jest.spyOn(Math, "random").mockReturnValue(0);
    try {
      const stop = connectEvents({
        url: "wss://api.example.test/v1/events",
        token: "yr1_" + "a".repeat(43),
        onEvent: jest.fn(),
        onStatus: jest.fn(),
        onForeground: (cb) => {
          onFg = cb;
          return () => undefined;
        },
      });
      expect(sockets).toHaveLength(1);
      // Fail twice so backoff is longer than firstWait (1000 ms).
      sockets[0]!.onclose?.();
      await jest.advanceTimersByTimeAsync(1_000);
      expect(sockets).toHaveLength(2);
      sockets[1]!.onclose?.();
      // Wall clock jumps forward 1 hour before foreground; elapsed time is still 0 ms.
      fakeWall += 3_600_000;
      onFg?.();
      await jest.advanceTimersByTimeAsync(100);
      // Must NOT reconnect immediately after only 100 ms elapsed.
      expect(sockets).toHaveLength(2);
      stop();
    } finally {
      (globalThis as { WebSocket: unknown }).WebSocket = orig;
    }
  });
});
