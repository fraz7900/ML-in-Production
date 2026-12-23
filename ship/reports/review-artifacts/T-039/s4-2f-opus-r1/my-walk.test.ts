/**
 * T-039 S4.2f: two phones, each with the test screen's own parts mounted as the app mounts them (`HarnessCall` with the
 * app's `CallLayer`, call screen and controller). The person's taps go through the buttons of those parts.
 */
import type { AccountId, Call, ServerEvent } from "@yaarian/shared";
import * as React from "react";
import { AppState } from "react-native";

import { createCallPanel, offerOf } from "../dev/callPanel";
import { BLOCK_MISSED_TEXT, BLOCK_UNKNOWN_TEXT, BLOCKING_TEXT, CallControls, CallNotices, HarnessCall, HEAR_AGAIN_TEXT, HEAR_LABEL, READY_TEXT, REFUSED_TEXT, STILL_CHECKING_TEXT, CHECKING_TEXT } from "../dev/HarnessCall";
import { createLineWriter } from "../dev/harnessLine";
import { createReport } from "../dev/harnessReport";
import { ApiError } from "../src/api/errors";
import { createAudioQueue } from "../src/calls/audioQueue";
import { CallController } from "../src/calls/CallController";
import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { CallOverlay } from "../src/ui/CallOverlay";
import { Button } from "../src/ui/kit";
import { CALL_ID, FRIEND, FRIENDSHIP, ME, makeCall } from "../test-support/fixtures";
import { FakeAudioBridge, FakeCapture, FakeRoom } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { deferred } from "../test-support/storageFakes";

const mockSockets = new Map<string, (event: ServerEvent) => void>();
jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("../src/events/eventSocket", () => ({
  connectEvents: (options: { token: string; onEvent: (event: ServerEvent) => void; onStatus: (status: string) => void }) => (mockSockets.set(options.token, options.onEvent), queueMicrotask(() => options.onStatus("open")), () => void mockSockets.delete(options.token)),
}));

const A = ME as AccountId;
const B = FRIEND as AccountId;
const settle = () => jest.advanceTimersByTimeAsync(0);
const wait = (seconds: number) => jest.advanceTimersByTimeAsync(seconds * 1_000);
const appState = AppState as unknown as { currentState: unknown };
let appListeners: ((state: string) => void)[] = [];

beforeEach(() => {
  jest.useFakeTimers();
  appState.currentState = "active";
  appListeners = [];
  jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
    appListeners.push(listener as (state: string) => void);
    return { remove: () => void (appListeners = appListeners.filter((item) => item !== listener)) } as never;
  });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

type Found = React.ReactElement<Record<string, unknown>>;
const findAll = (node: unknown, type: unknown): Found[] => {
  if (Array.isArray(node)) return node.flatMap((child) => findAll(child, type));
  if (!React.isValidElement(node)) return [];
  const element = node as Found;
  return [...(element.type === type ? [element] : []), ...Object.values(element.props).flatMap((value) => findAll(value, type))];
};
const textsOf = (node: unknown): string[] => {
  if (Array.isArray(node)) return node.flatMap(textsOf);
  if (typeof node === "string") return [node];
  if (!React.isValidElement(node)) return [];
  const { text, children } = (node as Found).props;
  return [...(typeof text === "string" ? [text] : []), ...textsOf(children)];
};
const press = (tree: unknown, label: string) => (findAll(tree, Button).find((item) => item.props.label === label)!.props.onPress as () => void)();

/** `order`: what reaches the other phone first when a call ends, the closed room or the event. */
async function world(order: "event" | "room" = "event") {
  let friends = true;
  let call: Call | null = null;
  let calls = 0;
  const rooms = new Map<AccountId, FakeRoom[]>([[A, []], [B, []]]);
  const publish = (to: AccountId[], event: object) => queueMicrotask(() => to.forEach((id) => mockSockets.get(id)?.({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", ...event } as ServerEvent)));
  const end = (by: AccountId, state: Call["state"], type: string) => {
    if (call === null || (call.state !== "ringing" && call.state !== "accepted")) return;
    call = { ...call, state };
    const closeRoom = () => {
      const room = rooms.get(by === A ? B : A)!.at(-1);
      if (room?.connected) room.emitDisconnected();
    };
    if (order === "room") closeRoom();
    publish([A, B], { type, callId: call.id, reason: "hangup" });
    if (order === "event") queueMicrotask(() => queueMicrotask(closeRoom));
  };
  const send = (me: AccountId) => async (spec: { path: string; body?: unknown }) => {
    if (spec.path === "/v1/calls") {
      if (!friends) throw new ApiError("not_found", 404);
      calls += 1;
      call = makeCall({ id: `${CALL_ID.slice(0, -1)}${calls}`, caller: me, callee: me === A ? B : A, ringExpiresAt: new Date(Date.now() + 60_000).toISOString() } as never);
      publish([call.callee as AccountId], { type: "call.ringing", call });
    } else if (spec.path.endsWith("/token")) {
      return { token: "jwt", serverUrl: "ws://127.0.0.1:17880", expiresAt: new Date(Date.now() + 30_000).toISOString() };
    } else if (spec.path.endsWith("/actions")) {
      const { action } = spec.body as { action: string };
      if (action === "accept") {
        call = { ...call!, state: "accepted" };
        publish([A, B], { type: "call.accepted", callId: call.id });
        return { call, acceptedByThisSession: true };
      }
      if (action === "decline") end(me, "declined", "call.declined");
      else if (action === "cancel") end(me, "cancelled", "call.cancelled");
      else end(me, "ended", "call.ended");
    }
    return { call: call!, acceptedByThisSession: undefined };
  };

  const phone = (me: AccountId) => {
    const lines: string[] = [];
    const broken = { writer: false };
    const report = createReport(
      createLineWriter((line) => {
        if (broken.writer) throw new Error("console");
        const { k, p, b, c, why, s } = JSON.parse(line.slice("YHARNESS1 ".length)) as Record<string, string | number | null>;
        lines.push([k === "tap" ? `tap ${b}` : (p ?? k), c, why ?? s].filter((word) => word !== null && word !== undefined).join(" "));
      }),
      Date.now,
    );
    const api = {
      send: async (spec: { path: string; body?: unknown; signal?: AbortSignal }): Promise<unknown> => {
        if (!spec.path.endsWith("/call-consent")) return send(me)(spec);
        const aborted = new Promise<never>((_resolve, reject) => spec.signal?.addEventListener("abort", () => reject(new ApiError("network", 0))));
        return Promise.race([api.consent(spec.signal), aborted]);
      },
      consent: async (signal?: AbortSignal) => {
        if (signal?.aborted) throw new ApiError("network", 0);
        if (!friends) throw new ApiError("not_found", 404);
        return { friendshipId: FRIENDSHIP, mine: true, mutual: true, warmedUp: true };
      },
      block: async (): Promise<void> => {
        friends = false;
        end(me, "ended", "call.ended");
      },
    };
    const log: string[] = [];
    const mic = new FakeCapture(log);
    const scope = new SessionScope({ api: api as never, bus: new EventBus() });
    const native = {
      audio: createAudioQueue(new FakeAudioBridge(log)),
      capture: mic,
      createRoom: () => (rooms.get(me)!.push(new FakeRoom(log)), rooms.get(me)!.at(-1)!),
      guard: { isInstalled: () => true, protect: () => undefined },
      sdk: { setLogLevel: () => undefined },
      // B's readings fail: the line is still written (F-T-039-1264).
      ...(me === B ? { probed: () => ({ room: null, get track(): never { throw new Error("native"); } }) } : {}),
    };
    const runtime = callRuntimeFor(scope, { selfId: me, environment: "test", native, acceptEnabled: true, captureEnabled: true })!;
    const finish = runtime.finish;
    const friendship = { id: FRIENDSHIP, friend: me === A ? B : A, friendHandle: "x", since: "" } as never;
    const session = { accountId: me, sessionToken: me, handle: "x", expiresAt: "" } as never;
    const props = { api: api as never, session, scope, wsOrigin: "ws://127.0.0.1:3000", environment: "test" as const, native, friendship, report };
    const mount = () => {
      const screen = mountShimmed(HarnessCall, props, { rerunEffects: true });
      const tree = screen.render();
      const layer = mountShimmed(CallLayer, findAll(tree, CallLayer)[0]!.props as never);
      layer.render();
      return { screen, layer, controls: findAll(tree, CallControls)[0]!.props as never };
    };
    let parts = mount();
    const overlay = () => findAll(parts.layer.render(), CallOverlay)[0];
    const controls = () => mountShimmed(CallControls, parts.controls).render();
    const notices = () => mountShimmed(CallNotices, findAll(overlay(), CallNotices)[0]!.props as never).render();
    const tap = (key: string) => {
      const shown = overlay()!;
      const actions = (shown.props.model as { actions: { key: string }[] }).actions.map((action) => action.key);
      expect(actions).toContain(key);
      (shown.props.onAction as (key: string) => void)(key);
    };
    return {
      overlay, api, scope, runtime, finish, mic, lines, broken, tap, notices,
      panel: () => (parts.controls as unknown as { panel: { subscribe: (listener: () => void) => void } }).panel,
      words: () => textsOf(controls()),
      button: () => findAll(controls(), Button)[0]?.props.label,
      call: () => press(controls(), findAll(controls(), Button)[0]!.props.label as string),
      block: () => (overlay()!.props.safety as Found).props.blockPeer as (peer: string) => Promise<string>,
      close: () => {
        if (overlay() !== undefined) tap("dismiss");
      },
      took: () => lines.splice(0),
      unmount: () => parts.screen.unmount(),
      mount: () => void (parts = mount()),
    };
  };
  const phones = { a: phone(A), b: phone(B) };
  await settle();
  return { ...phones, rooms, friends: () => friends, call: () => call };
}
type World = Awaited<ReturnType<typeof world>>;

async function connect({ a, b, rooms }: World) {
  a.call();
  await settle();
  b.tap("accept");
  await wait(1);
  for (const id of [A, B]) rooms.get(id)!.at(-1)!.setPeer(true);
  await settle();
}
const next = async ({ a, b }: World) => {
  await wait(1);
  a.close();
  b.close();
  await wait(1);
};


import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";

/** Question 3: random walks over both phones; words, button, microphone and lines are checked after every step. */
const random = (seed: number) => () => {
  seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296;
  return seed / 4_294_967_296;
};
const ALL = [READY_TEXT, REFUSED_TEXT, BLOCKING_TEXT, BLOCK_UNKNOWN_TEXT, CHECKING_TEXT, STILL_CHECKING_TEXT];

async function walk(seed: number): Promise<string[]> {
  const roll = random(seed);
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(roll() * items.length)]!;
  const w = await world(roll() < 0.5 ? "event" : "room");
  const problems: string[] = [];
  const steps: string[] = [];
  const history = { a: [] as string[], b: [] as string[] };
  const cut = { a: false, b: false };
  const pending = { a: 0, b: 0 };
  const mounted = { a: true, b: true };
  for (const side of ["a", "b"] as const) {
    const phone = w[side];
    const [me, peer] = side === "a" ? [A, B] : [B, A];
    const consent = phone.api.consent;
    phone.api.consent = async (signal) => {
      if (cut[side]) throw new ApiError("network", 0);
      return consent(signal);
    };
    const apply = phone.api.block;
    phone.api.block = async () => {
      const mode = pick(["ok", "ok", "slow", "refused", "lost", "late"] as const);
      steps.push(`  block mode ${mode}`);
      pending[side] += 1;
      const pause = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1_000));
      try {
        if (mode === "refused") throw new ApiError("network", 0);
        if (mode === "slow") await pause(7);
        if (mode === "late") {
          setTimeout(() => {
            void apply();
            mockSockets.get(me)?.({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", type: "block.applied", accountId: peer } as never);
          }, 36_000);
          await pause(30);
          throw new ApiError("network", 0);
        }
        await apply();
        if (mode === "lost") throw new ApiError("network", 0);
      } finally {
        pending[side] -= 1;
      }
    };
  }
  const check = (final = false) => {
    for (const side of ["a", "b"] as const) {
      const phone = w[side];
      const bad = (what: string) => problems.push(`seed ${seed} ${side}: ${what}\n    ${steps.slice(-14).join("\n    ")}`);
      const snapshot = phone.runtime.controller.snapshot();
      const live = phone.mic.tracks.some((track) => track.live);
      if (live && (snapshot.phase === "ended" || snapshot.phase === "idle")) bad("microphone on without a call");
      history[side].push(...phone.took());
      if (!mounted[side]) continue;
      const words = phone.words();
      const button = phone.button();
      const said = ALL.filter((text) => words.includes(text));
      if ((button !== undefined) !== words.includes(READY_TEXT)) bad(`button ${button} with ${JSON.stringify(words)}`);
      if (said.length > 1) bad(`two sentences ${JSON.stringify(words)}`);
      if (words.includes(REFUSED_TEXT) && w.friends()) bad("says refused although the server allows calls");
      if (words.includes(BLOCK_MISSED_TEXT) && !w.friends()) bad("NOT ARRIVED said although it has arrived");
      if (words.includes(BLOCKING_TEXT) && pending[side] === 0) bad("Blocking… without a Block under way");
      if (live && phone.overlay() === undefined) bad("microphone on without a call screen");
      if (final && phone.overlay() === undefined && w.friends() !== (button !== undefined)) bad(`at rest: friends ${w.friends()}, button ${button}, ${JSON.stringify(words)}`);
      if (final && phone.overlay() === undefined && w.friends() === words.includes(REFUSED_TEXT)) bad(`at rest: friends ${w.friends()}, ${JSON.stringify(words)}`);
    }
  };
  const remount = async (side: "a" | "b", background: boolean) => {
    appState.currentState = background ? "background" : "active";
    w[side].unmount();
    mounted[side] = false;
    if (background && w[side].mic.tracks.some((track) => track.live)) problems.push(`seed ${seed} ${side}: microphone on after the screen went in the background`);
    await jest.advanceTimersByTimeAsync(Math.floor(roll() * (background ? 5_000 : 900)));
    appState.currentState = "active";
    w[side].mount();
    mounted[side] = true;
    await settle();
  };
  for (let index = 0; index < 45; index += 1) {
    const side = pick(["a", "b"] as const);
    const phone = w[side];
    const peer = side === "a" ? B : A;
    const shown = phone.overlay();
    const actions = shown === undefined ? [] : (shown.props.model as { actions: { key: string }[] }).actions.map((action) => action.key);
    const choices: string[] = ["wait", "wait", "long", "cable", "remount", "remount in the background", "peer", "peer"];
    if (phone.button() !== undefined && shown === undefined) choices.push("call", "call", "call", "call");
    for (const key of actions) choices.push(`tap ${key}`, ...(key === "accept" ? ["tap accept", "tap accept", "tap accept"] : []));
    if (shown !== undefined && shown.props.safety !== null) choices.push("block");
    if (safetyOutboxFor(phone.scope)!.getSnapshot().length > 0) choices.push("try again", "close the box");
    const step = pick(choices);
    steps.push(`${side} ${step} [${phone.runtime.controller.snapshot().phase}]`);
    if (step === "wait") await wait(1 + Math.floor(roll() * 4));
    else if (step === "long") await wait(35);
    else if (step === "cable") cut[side] = !cut[side];
    else if (step === "remount") await remount(side, false);
    else if (step === "remount in the background") await remount(side, true);
    else if (step === "call") phone.call();
    else if (step === "block") void phone.block()(peer);
    else if (step === "try again") void safetyOutboxFor(phone.scope)!.retry(peer, (id) => phone.runtime.controller.blockPeer(id));
    else if (step === "close the box") safetyOutboxFor(phone.scope)!.dismiss(peer);
    else if (step === "peer") for (const id of [A, B]) { if (w.rooms.get(id)!.at(-1)?.connected) w.rooms.get(id)!.at(-1)!.setPeer(roll() < 0.8); }
    else phone.tap(step.slice(4));
    await settle();
    check();
    await wait(1);
    check();
  }
  // Everything whole again: both screens there, the cable in, the calls ended, nothing under way.
  cut.a = cut.b = false;
  await wait(80);
  for (const side of ["a", "b"] as const) {
    const live = w[side].runtime.controller.snapshot();
    if (live.phase !== "idle" && live.phase !== "ended") w[side].runtime.controller.hangUp(live.gen, live.callId);
    await settle();
    w[side].close();
  }
  await wait(40);
  steps.push("at rest");
  check(true);
  // Each call's lines: one number, one beginning, at most one "connected", one end, in this order.
  for (const side of ["a", "b"] as const) {
    const phases = history[side].filter((line) => /^(calling|ringing|connecting|connected|ended) /.test(line)).map((line) => line.split(" "));
    let number = 0;
    let seen: string[] = [];
    const done = () => {
      if (number > 0 && !/^(calling|ringing)( connecting)?( connected)? ended$/.test(seen.join(" "))) problems.push(`seed ${seed} ${side}: lines of call ${number}: ${seen.join(" ")}\n    ${history[side].join(" | ")}`);
    };
    for (const [phase, c] of phases) {
      if (Number(c) !== number) {
        done();
        if (Number(c) !== number + 1) problems.push(`seed ${seed} ${side}: call ${c} after ${number}`);
        number = Number(c);
        seen = [];
      }
      seen.push(phase!);
    }
    done();
  }
  w.a.unmount();
  w.b.unmount();
  return problems;
}

test("random walks", async () => {
  const from = 1;
  const problems: string[] = [];
  for (let seed = from; seed < from + 1500; seed += 1) {
    try {
      problems.push(...(await walk(seed)));
    } catch (error) {
      problems.push(`seed ${seed}: threw ${(error as Error).stack?.slice(0, 600)}`);
    }
    jest.clearAllTimers();
  }
  const kinds = new Map<string, number>();
  for (const problem of problems) {
    const kind = problem.split("\n")[0]!.replace(/^seed \d+ ?[ab]?: /, "");
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  }
  console.info(JSON.stringify([...kinds], null, 1));
  expect(problems.slice(0, 8).join("\n\n")).toBe("");
}, 300_000);
