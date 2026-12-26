// Review only, A7k: Block on a call's panel with the report form just opened; and a double tap on what lay over the question.
import * as React from "react";
import { begin, end, step } from "../hij/phone2";
import { FRIEND, jsonResponse } from "../hij/app";
import { mount } from "../hij/mount";
import { SafetyPanel } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/ui/ReportPanel";
import { incoming, ringing } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/callFakes";
import { chat } from "./eyes";

beforeEach(() => { begin(); jest.spyOn(Math, "random").mockReturnValue(0.5); });
afterEach(end);

test("on a call: Report, and Block 200 ms later: the block goes out at one tap", async () => {
  const block = jest.fn(async () => undefined);
  const s = mount(React.createElement(SafetyPanel, { api: { block, report: jest.fn() } as never, target: { accountId: FRIEND, context: "call" } as never, name: "calm_fox", onBlocked: jest.fn(), onBlockStart: jest.fn() }));
  await step(2_000); s.tap("Report"); await step(200); s.tap("Block"); await step(50);
  console.log("on a call, Block 200 ms after Report:", block.mock.calls.length, "| text:", s.text().slice(-80));
  expect(block).toHaveBeenCalledTimes(1); s.render(null);
});
test("the ended call's Close lies over the question; the second tap of a double tap on it reaches the red button", async () => {
  const c = await chat(); await c.e.tap("Block"); await step(2_000);
  const call = { ...incoming({ now: () => Date.now() } as never), ringExpiresAt: new Date(Date.now() + 50_000).toISOString() };
  c.t.w.special.set(`GET /v1/calls/${call.id}`, () => jsonResponse(call));
  c.t.owner.scopes.current()!.bus.publish(ringing(call as never)); await step(300);
  c.t.w.special.set(`GET /v1/calls/${call.id}`, () => jsonResponse({ ...call, state: "cancelled" }));
  c.t.owner.scopes.current()!.bus.publish({ type: "call.cancelled", callId: call.id } as never); await step(500);
  await c.e.tap("Close"); await step(50);
  const buttons = c.e.buttons(); if (c.e.has("Go back")) await c.e.tap("Block", -1); await step(100);
  console.log("60 ms after Close:", buttons.slice(-6), "blocks", c.blocks().length);
  expect(c.blocks()).toEqual([]); c.done();
});
