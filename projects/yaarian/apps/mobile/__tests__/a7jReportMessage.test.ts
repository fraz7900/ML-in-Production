/** T-048 A7j: "Report message" opens the report screen for that message. */
jest.mock("react", () => jest.requireActual("../../../node_modules/react"));
import { mount } from "../test-support/realApp/mount";
import React, { useState } from "react";
import { StyleSheet } from "react-native";

import type { ApiClient } from "../src/api/client";
import { EventBus } from "../src/events/bus";
import { ChatScreen, type ChatScreenProps } from "../src/screens/ChatScreen";
import { SafetyOutbox } from "../src/viewmodel/safetyOutbox";
import { CHAT_GONE_REPORT_TEXT } from "../src/viewmodel/goneTexts";
import { REPORT_THANKS_TEXT } from "../src/ui/ReportPanel";
import { FRIENDSHIP, makeMessage } from "../test-support/fixtures";
import { accountFor } from "../test-support/storageFakes";

const ME = accountFor("A") as never;
const THEM = accountFor("B") as never;
const M1 = { ...makeMessage("m1", "2026-12-24T01:00:00.000Z", THEM), text: "rude message one" };
const M2 = { ...makeMessage("m2", "2026-12-24T01:01:00.000Z", THEM), text: "other message two" };
const FRIENDSHIP_ITEM = { id: FRIENDSHIP, friend: THEM, friendHandle: "calm_fox", since: "2026-12-20T00:00:00.000Z", messagesSent: 2, messagesReceived: 2, warmedUp: true } as never;

beforeAll(() => jest.useFakeTimers());
afterAll(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

async function openChat(messages = [M1, M2]) {
  const reports: Record<string, unknown>[] = [];
  let current = messages;
  const api = {
    listMessages: async () => ({ items: current }),
    sendMessage: async () => M1,
    report: async (body: Record<string, unknown>) => {
      reports.push(body);
    },
    block: async () => undefined,
    lateSuccess: new Set(),
  } as unknown as ApiClient;
  const bus = new EventBus();
  const outbox = new SafetyOutbox(api, bus);
  const base: ChatScreenProps = { api, me: ME, friendship: FRIENDSHIP_ITEM, bus, onBack: jest.fn(), onBlocked: jest.fn(), outbox, resyncs: 0, unlisted: false };
  let setExtra!: (next: Partial<ChatScreenProps>) => void;
  function Host() {
    const [extra, update] = useState<Partial<ChatScreenProps>>({});
    setExtra = update;
    return React.createElement(ChatScreen, { ...base, ...extra });
  }
  const app = mount(React.createElement(Host));
  await app.pass(100);
  const press = async (label: string, index = 0) => {
    const matches = app.drawn().filter(({ props: p, words }) => typeof p.onPress === "function" && (p.label ?? words) === label);
    const found = matches[index];
    expect(found).toBeDefined();
    (found!.props.onPress as () => void)();
    await app.pass(100);
  };
  const type = async (label: string, value: string) => {
    const field = app.drawn().find(({ props: p }) => (p.label ?? p.accessibilityLabel) === label && typeof p.onChangeText === "function");
    expect(field).toBeDefined();
    field!.props.onChangeText!(value);
    await app.pass(100);
  };
  const rerender = async (next: Partial<ChatScreenProps>) => {
    setExtra(next);
    await app.pass(100);
  };
  return { app, reports, press, type, rerender, setMessages: (next: typeof messages) => (current = next) };
}

it("opens the report screen for that message, hides chat, keeps draft & Block, and clears messageId on Back", async () => {
  const c = await openChat();
  await c.type("Message", "half typed");
  await c.press("Report message", 0);
  expect(c.app.problems).toEqual([]);
  expect(c.app.text()).toContain("About this message:");
  expect(c.app.text()).toContain(M1.text);
  expect(c.app.drawn().some(({ props }) => props.label === "Block")).toBe(true);
  expect(c.app.drawn().some(({ props }) => props.label === "Report")).toBe(false);
  const hidden = c.app.drawn(true).find(({ props }) => props.accessibilityElementsHidden === true && props.importantForAccessibility === "no-hide-descendants");
  expect(hidden).toBeDefined();
  expect(StyleSheet.flatten(hidden!.props.style as never)).toMatchObject({ display: "none" });
  // Wait past the 500 ms Back tap guard added for F-T-048-577 before closing the report screen.
  await jest.advanceTimersByTimeAsync(600);
  await c.press("Back");
  expect(c.app.drawn().some(({ props }) => props.value === "half typed")).toBe(true);
  await c.press("Report");
  await c.press("Harassment");
  await jest.advanceTimersByTimeAsync(600);
  await c.press("Send report");
  expect(c.reports).toHaveLength(1);
  expect(c.reports[0]).not.toHaveProperty("messageId");
  c.app.unmount();
});

it("carries visible per-person draft words into message report and sends that messageId", async () => {
  const c = await openChat();
  await c.press("Report");
  await c.type("What happened? (optional)", "they were rude");
  await c.press("Report message", 0);
  expect(c.app.drawn().some(({ props }) => props.value === "they were rude")).toBe(true);
  await c.press("Harassment");
  await jest.advanceTimersByTimeAsync(600);
  await c.press("Send report");
  expect(c.reports).toEqual([{ targetAccountId: THEM, context: "chat", category: "harassment", text: "they were rude", messageId: M1.id }]);
  expect(c.app.text()).toContain(REPORT_THANKS_TEXT);
  c.app.unmount();
});

it("keeps quoted message and id if chat re-reads without it or goes away", async () => {
  const c = await openChat();
  await c.press("Report message", 0);
  c.setMessages([M2]);
  await c.rerender({ resyncs: 1 });
  expect(c.app.text()).toContain(M1.text);
  await c.rerender({ unlisted: true });
  expect(c.app.text()).toContain(CHAT_GONE_REPORT_TEXT);
  expect(c.app.text()).toContain(M1.text);
  await c.press("Harassment");
  await jest.advanceTimersByTimeAsync(600);
  await c.press("Send report");
  expect(c.reports).toEqual([{ targetAccountId: THEM, context: "chat", category: "harassment", messageId: M1.id }]);
  c.app.unmount();
});
