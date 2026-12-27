// T-041 S7 P8c: my switch "practice requests" in Settings.
import * as React from "react";

import { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { messageFor } from "../src/hooks/loaderStore";
import { createOwnState, type OwnStateWord } from "../src/practice/ownState";
import { createPracticeApi, type OwnReply } from "../src/practice/practiceApi";
import { SettingsHome } from "../src/screens/NotYet";
import { PracticeRequestsSwitch } from "../src/ui/PracticePart";
import { settle } from "../test-support/callFakes";
import { TOKEN } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";
import { deferred } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);

const LABEL = "Practice requests";
const SENTENCE = "Others can ask you for a practice call. Friends can still call you when this is off.";
const lost = new ApiError("network", 0);

interface Element { type: unknown; props: Record<string, unknown> }
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const props = node.props as Record<string, unknown>;
  return [{ type: node.type, props }, ...elements(props.children)];
}

/** The real store with a server that answers by hand. */
function world() {
  const reads: ReturnType<typeof deferred<OwnReply>>[] = [];
  const saves: ReturnType<typeof deferred<OwnReply>>[] = [];
  const sent: boolean[] = [];
  const own = createOwnState(
    () => {
      reads.push(deferred<OwnReply>());
      return reads.at(-1)!.promise;
    },
    (on) => {
      sent.push(on);
      saves.push(deferred<OwnReply>());
      return saves.at(-1)!.promise;
    },
  );
  const mount = mountShimmed(PracticeRequestsSwitch, { own });
  const tree = () => elements(mount.render());
  const toggle = () => tree().find(({ props }) => "onValueChange" in props);
  const view = () => (toggle() === undefined ? null : [toggle()!.props.value, toggle()!.props.disabled]);
  const notice = () => tree().find(({ props }) => "tone" in props)!.props.text;
  const flip = async (value: boolean) => {
    (toggle()!.props.onValueChange as (on: boolean) => void)(value);
    await settle();
  };
  const read = async (state: OwnStateWord, requestsOn: boolean | null) => {
    own.read();
    reads.at(-1)!.resolve({ state, requestsOn });
    await settle();
  };
  return { own, reads, saves, sent, tree, toggle, view, notice, flip, read };
}

const on: OwnReply = { state: "ready", requestsOn: true };
const off: OwnReply = { state: "ready", requestsOn: false };

describe("when the switch is there", () => {
  it.each(["ready", "email_not_confirmed"] as const)("with %s, one switch with its one sentence", async (state) => {
    const t = world();
    await t.read(state, true);
    expect(t.view()).toEqual([true, false]);
    expect(t.toggle()!.props).toMatchObject({ accessibilityLabel: LABEL, accessibilityHint: SENTENCE });
    expect(t.tree().flatMap(({ props }) => (typeof props.children === "string" ? [props.children] : []))).toEqual([LABEL, SENTENCE]);
  });

  it.each([
    ["nothing is known", null],
    ["practice calls are off for me", ["practice_off", true]],
    ["the server does not know the switch", ["ready", null]],
  ] as const)("is not there while %s", async (_, word) => {
    const t = world();
    if (word !== null) await t.read(word[0], word[1]);
    expect(t.tree()).toEqual([]);
  });

  it("is not there without a door: Settings shows no text of it, and nothing is sent", () => {
    expect(mountShimmed(PracticeRequestsSwitch, { own: null }).render()).toBeNull();
    const settings = elements(mountShimmed(SettingsHome, { onSignOut: jest.fn() }).render());
    expect(settings.find(({ type }) => type === PracticeRequestsSwitch)!.props.own).toBeNull();
  });

  it("is part of Settings with a door", () => {
    const { own } = world();
    const settings = elements(mountShimmed(SettingsHome, { onSignOut: jest.fn(), practiceOwn: own }).render());
    expect(settings.find(({ type }) => type === PracticeRequestsSwitch)!.props.own).toBe(own);
  });
});

describe("a tap", () => {
  it("sends one change, shows the new position and takes no second tap until it is answered", async () => {
    const t = world();
    await t.read("ready", true);
    await t.flip(false);
    expect(t.view()).toEqual([false, true]);
    await t.flip(true);
    expect([t.sent, t.view()]).toEqual([[false], [false, true]]);
    t.saves[0]!.resolve(off);
    await settle();
    expect([t.view(), t.notice(), t.reads.length]).toEqual([[false, false], null, 1]);
  });

  it("after a 5xx the state is read first; not saved, it goes back and says so (F-T-041-2657)", async () => {
    const t = world();
    await t.read("ready", true);
    await t.flip(false);
    const failure = new ApiError("internal", 500);
    t.saves[0]!.reject(failure);
    await settle();
    expect([t.reads.length, t.view()]).toEqual([2, [false, true]]);
    t.reads[1]!.resolve(on);
    await settle();
    expect([t.view(), t.notice()]).toEqual([[true, false], messageFor(failure)]);
  });

  it.each([new ApiError("rate_limited", 429)])(
    "a failure (%s) puts it back and says so; the next tap takes the text away", async (failure) => {
      const t = world();
      await t.read("ready", true);
      await t.flip(false);
      t.saves[0]!.reject(failure);
      await settle();
      expect([t.view(), t.notice(), t.reads.length]).toEqual([[true, false], messageFor(failure), 1]);
      await t.flip(false);
      expect(t.notice()).toBeNull();
    },
  );

  it.each([
    ["it was saved", off, [false, false], null],
    ["it was not", on, [true, false], messageFor(lost)],
    ["nothing", null, [true, false], messageFor(lost)],
  ] as const)("without an answer the state is read, and the server says %s", async (_, says, view, text) => {
    const t = world();
    await t.read("ready", true);
    await t.flip(false);
    t.saves[0]!.reject(lost);
    await settle();
    expect([t.reads.length, t.view()]).toEqual([2, [false, true]]);
    if (says === null) t.reads[1]!.reject(lost);
    else t.reads[1]!.resolve(says);
    await settle();
    expect([t.view(), t.notice()]).toEqual([view, text]);
  });
});

describe("the newest answer counts", () => {
  it("a read sent before the change and answered after it is dropped", async () => {
    const t = world();
    await t.read("ready", true);
    t.own.read();
    await t.flip(false);
    t.saves[0]!.resolve(off);
    await settle();
    t.reads[1]!.resolve(on);
    await settle();
    expect(t.view()).toEqual([false, false]);
  });

  it("the reply to the change counts over a read that was sent and answered while it was out", async () => {
    const t = world();
    await t.read("ready", true);
    await t.flip(false);
    await t.read("ready", true);
    expect(t.view()).toEqual([false, true]);
    t.saves[0]!.resolve(off);
    await settle();
    expect(t.view()).toEqual([false, false]);
  });

  it("a read after it counts again, and nothing is sent after the session", async () => {
    const t = world();
    await t.read("ready", true);
    await t.flip(false);
    t.saves[0]!.resolve(off);
    await settle();
    await t.read("ready", true);
    expect(t.view()).toEqual([true, false]);
    t.own.close();
    await expect(t.own.setRequests(false)).resolves.toBeNull();
    expect(t.sent).toEqual([false]);
  });
});

describe("the requests to the server", () => {
  function server(reply: unknown) {
    const seen: unknown[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen.push([init.method, new URL(url).pathname, typeof init.body === "string" ? JSON.parse(init.body) : null]);
      return new Response(JSON.stringify(reply), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
    const client = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
    return { seen, api: createPracticeApi(client) };
  }

  it.each([false, true])("puts the one word %s and reads the state back", async (word) => {
    const t = server({ state: "ready", requestsOn: word });
    await expect(t.api.setRequests(word)).resolves.toEqual({ state: "ready", requestsOn: word });
    expect(t.seen).toEqual([["PUT", "/v1/me/practice", { requestsOn: word }]]);
  });

  it("takes a reply of an older server as unknown", async () => {
    await expect(server({ state: "ready" }).api.ownState()).resolves.toEqual({ state: "ready", requestsOn: null });
  });
});
