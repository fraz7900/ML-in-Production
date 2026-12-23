/** PR #182 review: the real RequestsScreen, useHandles, useLoader, ApiClient and ScopeOwner under real React (react-dom). */
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import { ApiClient } from "@app/api/client";
import { useHandles } from "@app/hooks/useHandles";
import { RequestsScreen } from "@app/screens/RequestsScreen";
import { ScopeOwner, type SessionScope } from "@app/sync/sessionScope";
import { handleBookFor } from "@app/viewmodel/handleBook";
import { makeRequest } from "@support/fixtures";
import { accountFor, sessionOf, tokenFor } from "@support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }), { virtual: true });
jest.mock("expo-secure-store", () => ({}), { virtual: true });

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const clock = { now: 1_000_000 };
let root: Root;
let box: HTMLElement;
beforeEach(() => {
  jest.spyOn(Date, "now").mockImplementation(() => clock.now);
  box = document.createElement("div");
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.restoreAllMocks();
});

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const ids = (n: number) => Array.from({ length: n }, (_, i) => `acct_${String(i).padStart(22, "0")}` as any);
const reply = (status: number, body: unknown) => ({ ok: status < 300, status, headers: new Map(), json: async () => body }) as any;

function world(from: any[]) {
  const held: { token: string; id: string; go: (r?: any) => void }[] = [];
  let hold = false;
  let limited = new Set<string>();
  const reads: string[] = [];
  const nameOf = (token: string) => (token === tokenFor("A") ? "from_a" : "from_b");
  const fetchImpl = ((url: string, init: any) => {
    const token = init.headers.Authorization.slice(7);
    const id = url.split("/v1/profiles/")[1];
    if (url.includes("friend-requests")) {
      const letter = token === tokenFor("A") ? "A" : "B";
      const items = from.map((f, i) => makeRequest({ id: `freq_${String(i).padStart(22, "0")}` as any, from: f, to: accountFor(letter) as any }));
      return Promise.resolve(reply(200, { items }));
    }
    if (id === undefined) return Promise.resolve(reply(401, { error: "unauthorized" }));
    reads.push(id);
    const ok = () => (limited.has(id) ? reply(429, { error: "rate_limited" }) : reply(200, { accountId: id, handle: nameOf(token), interests: [], languages: ["en"] }));
    if (!hold) return Promise.resolve(ok());
    return new Promise((resolve) => held.push({ token, id, go: (r) => resolve(r ?? ok()) }));
  }) as any;
  const client = new ApiClient({ baseUrl: "http://127.0.0.1:3000", getToken: () => null, fetchImpl });
  const owner = new ScopeOwner(client, () => undefined);
  return { held, reads, client, owner, setHold: (v: boolean) => (hold = v), setLimited: (v: any[]) => (limited = new Set(v)),
    signIn: (l: "A" | "B") => (owner.opened(sessionOf(l)), owner.current()!) };
}

const screen = (scope: SessionScope, letter: "A" | "B") => (
  <RequestsScreen api={scope.api} me={accountFor(letter) as any} bus={scope.bus} onFriendsChanged={() => undefined} scope={scope} />
);
const names = () => (box.textContent!.match(/From (from_a|from_b|Someone)/g) ?? []).map((s) => s.slice(5));

describe.each([["plain", false], ["StrictMode", true]] as const)("%s", (_name, strict) => {
  const wrap = (node: React.ReactElement) => (strict ? <React.StrictMode>{node}</React.StrictMode> : node);

  it("a mounted screen redraws when the names arrive, and empties at once on sign-out", async () => {
    const w = world(ids(3));
    w.setHold(true);
    const scope = w.signIn("A");
    await act(async () => { root.render(wrap(screen(scope, "A"))); await flush(); });
    expect(names()).toEqual(["Someone", "Someone", "Someone"]);
    expect(w.held).toHaveLength(3);
    await act(async () => { w.held[1]!.go(); await flush(); });
    expect(names().filter((n) => n === "from_a")).toHaveLength(1);
    await act(async () => { w.held[0]!.go(); w.held[2]!.go(); await flush(); });
    expect(names()).toEqual(["from_a", "from_a", "from_a"]);
    await act(async () => { void w.owner.ending(sessionOf("A"), "signOut"); });
    expect(names()).toEqual(["Someone", "Someone", "Someone"]);
  });

  it("a 401 while mounted empties the names; a late answer changes nothing", async () => {
    const w = world(ids(2));
    w.setHold(true);
    const scope = w.signIn("A");
    await act(async () => { root.render(wrap(screen(scope, "A"))); await flush(); });
    await act(async () => { w.held[0]!.go(); await flush(); });
    expect(names()).toContain("from_a");
    await act(async () => { await scope.api.getMyProfile().catch(() => undefined); });
    expect(names()).toEqual(["Someone", "Someone"]);
    await act(async () => { w.held[1]!.go(); await flush(); });
    expect(names()).toEqual(["Someone", "Someone"]);
  });

  it("the same mounted component moved straight to another scope never shows a name from the earlier one", async () => {
    const list = ids(2);
    const w = world(list);
    const shown: string[] = [];
    const Probe = ({ scope }: { scope: SessionScope }) => {
      const handleOf = useHandles(scope, list);
      const text = list.map(handleOf).join(",");
      shown.push(text);
      return <span>{text}</span>;
    };
    const show = async (scope: SessionScope) => { await act(async () => { root.render(wrap(<Probe scope={scope} />)); await flush(); }); };
    const signIn = async (letter: "A" | "B") => { let s!: SessionScope; await act(async () => { s = w.signIn(letter); }); return s; };
    const release = async (letter: "A" | "B") =>
      act(async () => { w.held.filter((h) => h.token === tokenFor(letter)).forEach((h) => h.go()); await flush(); });

    const a = await signIn("A");
    await show(a);
    expect(box.textContent).toBe("from_a,from_a");
    w.setHold(true);
    shown.length = 0;
    const again = await signIn("A"); // the same person again: a new scope and a new book
    expect(handleBookFor(a)).toBeNull();
    await show(again);
    expect(box.textContent).toBe("Someone,Someone");
    const b = await signIn("B");
    await show(b);
    await release("A");
    expect(box.textContent).toBe("Someone,Someone");
    await release("B");
    expect(box.textContent).toBe("from_b,from_b");
    expect(shown.join()).not.toContain("from_a"); // not even for one render
  });

  it("sees a change (name or close) that lands between the first render and the subscription", async () => {
    for (const change of ["name", "close"] as const) {
      const [id] = ids(1);
      const w = world([id]);
      const scope = w.signIn("A");
      const book = handleBookFor(scope)!;
      if (change === "close") { book.request([id]); await flush(); }
      let fired = false;
      const Probe = () => {
        const handleOf = useHandles(scope, [id]);
        // A layout effect runs after the first render's commit and before useSyncExternalStore subscribes.
        React.useLayoutEffect(() => {
          if (fired) return;
          fired = true;
          if (change === "name") (book as any).reads.set(id, { since: 0 }), (book as any).remember(id, "early");
          else scope.close();
        }, []);
        return <span>{handleOf(id)}</span>;
      };
      await act(async () => { root.render(wrap(<Probe key={change} />)); });
      expect(fired).toBe(true);
      expect(box.textContent).toBe(change === "name" ? "early" : "Someone");
    }
  });

  it("reopening asks nothing for 60 s, then only for the refused ids, and unmounting leaves no listener", async () => {
    const all = ids(5);
    const w = world(all);
    w.setLimited(all.slice(3));
    const scope = w.signIn("A");
    const open = async () => {
      await act(async () => { root.render(wrap(screen(scope, "A"))); await flush(); });
      const shown = names();
      await act(async () => root.render(null));
      return shown;
    };
    expect((await open()).filter((n) => n === "Someone")).toHaveLength(2);
    for (let i = 0; i < 10; i += 1) await open();
    expect(w.reads).toHaveLength(5);
    expect((handleBookFor(scope) as any).listeners.size).toBe(1); // only the constructor's no-op
    clock.now += 60_000;
    for (let i = 0; i < 10; i += 1) await open(); // still refused: one more read each, not ten
    expect(w.reads.slice(5).sort()).toEqual([...all.slice(3)].sort());
    clock.now += 60_000;
    w.setLimited([]);
    expect(await open()).toEqual(Array(5).fill("from_a"));
    expect(w.reads).toHaveLength(9);
  });
});
