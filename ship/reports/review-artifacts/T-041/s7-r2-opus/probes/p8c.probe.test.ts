// Round 1 of P8c (45b495f5): the switch over the real store. A name with OPEN: what I expect and the code does not hold.
import * as React from "react";

import { ApiError } from "../../../projects/yaarian/apps/mobile/src/api/errors";
import { createOwnState } from "../../../projects/yaarian/apps/mobile/src/practice/ownState";
import type { OwnReply } from "../../../projects/yaarian/apps/mobile/src/practice/practiceApi";
import { PracticeRequestsSwitch } from "../../../projects/yaarian/apps/mobile/src/ui/PracticePart";
import { settle } from "../../../projects/yaarian/apps/mobile/test-support/callFakes";
import { mountShimmed } from "../../../projects/yaarian/apps/mobile/test-support/reactShim";

jest.mock("react", () =>
  (jest.requireActual("../../../projects/yaarian/apps/mobile/test-support/reactShim") as typeof import("../../../projects/yaarian/apps/mobile/test-support/reactShim"))
    .shimmedReact(jest.requireActual("react")),
);

interface Element { type: unknown; props: Record<string, any> }
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const props = node.props as Record<string, any>;
  return [{ type: node.type, props }, ...elements(props.children)];
}

/** A server with a stored position; `next` decides what becomes of the next change, `reads` whether a read is answered. */
function world(start = false) {
  const server = { on: start, next: "ok" as "ok" | "saved-500" | "saved-lost" | "not-saved-500", reads: true, late: null as null | (() => void) };
  const word = (): OwnReply => ({ state: "ready", requestsOn: server.on });
  const own = createOwnState(
    () => (server.reads ? Promise.resolve(word()) : Promise.reject(new ApiError("network", 0))),
    async (on) => {
      if (server.next !== "not-saved-500") server.on = on;
      if (server.next === "saved-500" || server.next === "not-saved-500") throw new ApiError("internal", 500);
      if (server.next === "saved-lost") throw new ApiError("network", 0);
      return word();
    },
  );
  const mount = mountShimmed(PracticeRequestsSwitch, { own });
  const tree = () => elements(mount.render());
  const toggle = () => tree().find(({ props }) => "onValueChange" in props);
  const notice = () => tree().find(({ props }) => "tone" in props)?.props.text ?? null;
  const flip = async (value: boolean) => { toggle()!.props.onValueChange(value); await settle(); };
  const read = async () => { own.read(); await settle(); };
  return { server, own, toggle, notice, flip, read };
}

it("saved: the switch and the server agree; a lost reply is settled by a read", async () => {
  for (const next of ["ok", "saved-lost", "not-saved-500"] as const) {
    const t = world(true);
    await t.read();
    t.server.next = next;
    await t.flip(false);
    expect([next, t.toggle()!.props.value, t.toggle()!.props.disabled]).toEqual([next, t.server.on, false]);
  }
});

it("OPEN: a 5xx that came after the change was stored: the switch shows what the server has", async () => {
  const t = world(false);
  await t.read();
  t.server.next = "saved-500"; // the UPDATE is through, the read of the own state after it failed, or the proxy's 504
  await t.flip(true);
  expect([t.server.on, t.toggle()!.props.value]).toEqual([true, true]);
});

it("OPEN: the text of a failure goes when a later read shows that the change was saved", async () => {
  const t = world(false);
  await t.read();
  t.server.next = "saved-lost";
  t.server.reads = false;
  await t.flip(true);
  expect(t.toggle()!.props.value).toBe(false);
  expect(t.notice()).not.toBeNull();
  t.server.reads = true;
  await t.read();
  expect([t.toggle()!.props.value, t.notice()]).toEqual([true, null]);
});

it("another device's change is seen at the next read; two quick taps are one change", async () => {
  const t = world(true);
  await t.read();
  t.server.on = false;
  await t.read();
  expect(t.toggle()!.props.value).toBe(false);
  const press = t.toggle()!.props.onValueChange;
  press(true);
  press(false);
  await settle();
  expect([t.server.on, t.toggle()!.props.value]).toEqual([true, true]);
});

it("signing out while the change is out: nothing is thrown, nothing shown, nothing sent", async () => {
  const t = world(true);
  await t.read();
  t.toggle()!.props.onValueChange(false);
  t.own.close();
  await settle();
  expect([t.own.get(), t.own.requestsOn(), t.own.saving(), t.toggle()]).toEqual([null, null, false, undefined]);
});
