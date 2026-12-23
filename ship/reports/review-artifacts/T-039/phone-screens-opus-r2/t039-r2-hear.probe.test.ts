/**
 * Review probe, round 2 (F-T-039-1242): the design's PASS rule 3 wants "I hear the other side" tapped on each phone in the
 * first AND in the last minute. RED on head 34b097c3: after the first tap the button is gone for the rest of the call.
 */
import * as React from "react";

import { createCallPanel } from "../dev/callPanel";
import { CallNotices, HEAR_LABEL } from "../dev/HarnessCall";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { mountShimmed } from "../test-support/reactShim";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

const labels = (node: unknown): unknown[] => {
  if (Array.isArray(node)) return node.flatMap(labels);
  if (!React.isValidElement(node)) return [];
  const props = (node as React.ReactElement<Record<string, unknown>>).props;
  return [props.label, ...Object.values(props).flatMap(labels)].filter((label) => label !== undefined);
};

test("the button is there in the first minute and again in the last minute of a five-minute call", () => {
  jest.useFakeTimers();
  const call = { phase: "active", gen: 4, connected: true, peerAbsence: null, endedReason: null, overlay: true };
  const runtime = { controller: { snapshot: () => call, subscribe: () => () => undefined } } as never;
  const panel = createCallPanel({ api: {} as never, runtime, friendship: null });
  const stop = panel.start();
  const scope = new SessionScope({ api: {} as never, bus: new EventBus() });
  const shown = () => labels(mountShimmed(CallNotices, { panel, runtime, scope }).render());
  jest.advanceTimersByTime(20_000);
  const first = shown().includes(HEAR_LABEL);
  panel.heard();
  jest.advanceTimersByTime(250_000);
  const last = shown().includes(HEAR_LABEL);
  stop();
  jest.useRealTimers();
  expect({ first, last }).toEqual({ first: true, last: true });
});
