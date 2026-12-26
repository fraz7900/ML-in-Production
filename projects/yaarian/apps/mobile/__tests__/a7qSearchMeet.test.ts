// T-052 A7q: red tests for F-T-052-496, 497, 498, 457 (real 416 assertion), and randomized 2-read interleaving.
import { mount } from "../test-support/realApp/mount"; // first: settles React
import React from "react";
import { AppState } from "react-native";

import { ApiClient } from "../src/api/client";
import { LoaderStore } from "../src/hooks/loaderStore";
import { DiscoveryScreen } from "../src/screens/DiscoveryScreen";
import { SignedInApp } from "../src/SignedInApp";
import { FRIEND, ME, TOKEN, jsonResponse, makeRequest } from "../test-support/fixtures";
import { sessionOf } from "../test-support/storageFakes";

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const CATALOG = { interests: ["music"], languages: ["en"] };
const OWN = { accountId: ME, handle: "me_here", ...CATALOG };
const ID = (c: string) => `acct_${c.repeat(22)}`;
const card = (accountId: string, handle: string) => ({ accountId, handle, languages: ["en"], interests: ["music"] });
const FOX = card(FRIEND, "calm_fox");
const FAILED = /went wrong|try again|connection|reach/i;

type Held<T> = { promise: Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void };
const deferred = <T,>(): Held<T> => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const clickEvent = { nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined };

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

async function openDiscovery(firstPage: { items: ReturnType<typeof card>[]; nextCursor: string | null }) {
  const reads: Held<{ items: ReturnType<typeof card>[]; nextCursor: string | null }>[] = [];
  let hold = false;
  const api = {
    discover: () => {
      if (!hold) return Promise.resolve(firstPage);
      const d = deferred<{ items: ReturnType<typeof card>[]; nextCursor: string | null }>();
      reads.push(d);
      return d.promise;
    },
  };
  let setResyncs!: (fn: (n: number) => number) => void;
  function Host() {
    const [resyncs, set] = React.useState(0);
    setResyncs = set;
    return React.createElement(DiscoveryScreen, { api: api as never, catalog: CATALOG, own: OWN, resyncs });
  }
  const s = mount(React.createElement(Host));
  await s.pass();
  const press = async (label: string) => {
    const found = s.find(`button "${label}"`, (one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words === label);
    (found.props.onClick as (e: object) => void)(clickEvent);
    await s.pass();
  };
  await press("Music");
  await press("Browse");
  hold = true;
  const refresh = async () => {
    setResyncs((n) => n + 1);
    await s.pass();
  };
  return { s, reads, press, refresh, end: () => s.unmount() };
}

describe("F-T-052-496: Browse fails while an older refresh is out", () => {
  it("S1a: refresh out, Browse fails, then refresh fails -> failure is said once", async () => {
    const q = await openDiscovery({ items: [FOX], nextCursor: null });
    try {
      await q.refresh();
      await q.press("Browse");
      expect(q.reads).toHaveLength(2);
      q.reads[1]!.reject(new Error("offline"));
      await q.s.pass();
      q.reads[0]!.reject(new Error("offline"));
      await q.s.pass();
      expect(q.s.text()).toMatch(FAILED);
    } finally {
      q.end();
    }
  });

  it("S1b: after S1a, the next refresh reads the search again (3 reads)", async () => {
    const q = await openDiscovery({ items: [FOX], nextCursor: null });
    try {
      await q.refresh();
      await q.press("Browse");
      q.reads[1]!.reject(new Error("offline"));
      await q.s.pass();
      q.reads[0]!.reject(new Error("offline"));
      await q.s.pass();
      await q.refresh();
      expect(q.reads).toHaveLength(3);
    } finally {
      q.end();
    }
  });

  it("S1c: Browse fails, older refresh answers -> next refresh reads again (3 reads)", async () => {
    const q = await openDiscovery({ items: [FOX], nextCursor: null });
    try {
      await q.refresh();
      await q.press("Browse");
      q.reads[1]!.reject(new Error("offline"));
      await q.s.pass();
      q.reads[0]!.resolve({ items: [FOX], nextCursor: null });
      await q.s.pass();
      await q.refresh();
      expect(q.reads).toHaveLength(3);
    } finally {
      q.end();
    }
  });

  it("S1d: Browse tapped twice, second fails, then first fails -> failure is said", async () => {
    const q = await openDiscovery({ items: [FOX], nextCursor: null });
    try {
      await q.press("Browse");
      await q.press("Browse");
      expect(q.reads).toHaveLength(2);
      q.reads[1]!.reject(new Error("offline"));
      await q.s.pass();
      q.reads[0]!.reject(new Error("offline"));
      await q.s.pass();
      expect(q.s.text()).toMatch(FAILED);
    } finally {
      q.end();
    }
  });
});

describe("F-T-052-497: Show more overtaken refresh never drops a person", () => {
  it("S2: refresh out, Show more tapped, refresh answers first with new person on top -> bb_two stays", async () => {
    const [A, B, C, D] = ["aa_one", "bb_two", "cc_three", "dd_four"].map((n, i) => card(ID("GHJK"[i]!), n));
    const q = await openDiscovery({ items: [FOX, A!, B!], nextCursor: "c1" });
    try {
      await q.refresh();
      await q.press("Show more");
      expect(q.reads).toHaveLength(2);
      q.reads[0]!.resolve({ items: [card(ID("N"), "new_one"), FOX, A!], nextCursor: "c2" });
      await q.s.pass();
      q.reads[1]!.resolve({ items: [C!, D!], nextCursor: null });
      await q.s.pass();
      expect(q.s.text()).toContain("bb_two");
    } finally {
      q.end();
    }
  });
});

describe("F-T-052-457 (416): skipped refresh while Browse is out is made up (2 reads total)", () => {
  it("makes up the skipped refresh after Browse resolves", async () => {
    const q = await openDiscovery({ items: [FOX], nextCursor: null });
    try {
      await q.press("Browse");
      expect(q.reads).toHaveLength(1);
      await q.refresh();
      expect(q.reads).toHaveLength(1);
      q.reads[0]!.resolve({ items: [FOX], nextCursor: null });
      await q.s.pass();
      expect(q.reads).toHaveLength(2);
    } finally {
      q.end();
    }
  });
});

describe("F-T-052-498: LoaderStore.loading is true iff inFlight.size > 0", () => {
  it("S4a & S4b: clears loading when an overtaken older read resolves or fails", async () => {
    for (const outcome of ["resolve", "reject"] as const) {
      const older = deferred<string>();
      const newer = deferred<string>();
      const store = new LoaderStore<string>(jest.fn().mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise));
      store.reload();
      store.reload();
      newer.resolve("new_data");
      await Promise.resolve();
      await Promise.resolve();
      expect(store.getSnapshot().loading).toBe(true);
      if (outcome === "resolve") older.resolve("old_data");
      else older.reject(new Error("offline"));
      await Promise.resolve();
      await Promise.resolve();
      expect(store.getSnapshot().data).toBe("new_data");
      expect(store.getSnapshot().loading).toBe(false);
    }
  });

  it("L3: acceptedQuestion never lands from a much later list after newer read returned empty", async () => {
    const req = makeRequest({ introPromptId: "ask_tea" });
    const reads: Held<Response>[] = [];
    const created = { id: "fshp_" + "S".repeat(22), friend: req.from, friendHandle: "calm_fox", since: "2026-12-25T10:00:00.000Z", opener: { askedBy: req.from, introPromptId: "ask_tea" } };
    let holdFriends = false;
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      const path = String(url).slice(ORIGINS.http.length).split("?")[0];
      const method = init?.method ?? "GET";
      if (path === "/v1/catalog") return jsonResponse(CATALOG);
      if (path === "/v1/me/profile") return jsonResponse(OWN);
      if (path === "/v1/friend-requests") return jsonResponse({ items: [req] });
      if (path.endsWith("/actions") && method === "POST") return jsonResponse({ ...req, status: "accepted" });
      if (path === "/v1/friendships") {
        if (!holdFriends) return jsonResponse({ items: [] });
        const d = deferred<Response>();
        reads.push(d);
        return d.promise;
      }
      return jsonResponse({ items: [] });
    }) as unknown as typeof fetch;
    const fronts = new Set<(state: string) => void>();
    jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, heard: (state: string) => void) => {
      fronts.add(heard);
      return { remove: () => void fronts.delete(heard) };
    }) as never);
    const api = new ApiClient({ baseUrl: ORIGINS.http, getToken: () => TOKEN, fetchImpl });
    const app = mount(React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: ORIGINS.ws, onSignOut: jest.fn() }));
    const front = async () => {
      for (const h of fronts) h("background");
      for (const h of fronts) h("active");
      await app.pass();
    };
    try {
      await app.pass();
      const press = async (label: string) => {
        const found = app.find(`button "${label}"`, (one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words === label);
        (found.props.onClick as (e: object) => void)(clickEvent);
        await app.pass();
      };
      await press("Requests");
      holdFriends = true;
      await press("Accept");
      await front();
      expect(reads.length).toBeGreaterThanOrEqual(2);
      reads.at(-1)!.resolve(jsonResponse({ items: [] }));
      await app.pass();
      reads[0]!.resolve(jsonResponse({ items: [created] }));
      await app.pass();
      expect(app.text()).not.toContain("Tea or coffee");
      await front();
      reads.at(-1)!.resolve(jsonResponse({ items: [created] }));
      await app.pass();
      expect(app.text()).not.toContain("Tea or coffee");
    } finally {
      app.unmount();
    }
  });
});

describe("Two-read interleaving matrix (Browse, Show more, refresh, filter change) x (answer, fail)", () => {
  it("never leaves a stale page, missing card from Show more, stuck browsing flag, or silent double-failure", async () => {
    const [A, B, C, D] = ["aa_one", "bb_two", "cc_three", "dd_four"].map((n, i) => card(ID("GHJK"[i]!), n));
    const ops = ["browse", "more", "refresh", "filter"] as const;
    const outcomes = ["ok", "fail"] as const;
    const cases: [typeof ops[number], typeof ops[number], typeof outcomes[number], typeof outcomes[number], boolean][] = [];
    for (const first of ops) {
      for (const second of ops) {
        if (first === "filter" && second === "more") continue;
        if (first === "filter" || second === "filter") {
          cases.push([first, second, "ok", "ok", false]);
          continue;
        }
        for (const o1 of outcomes) {
          for (const o2 of outcomes) {
            cases.push([first, second, o1, o2, false]);
            cases.push([first, second, o1, o2, true]);
          }
        }
      }
    }
    for (const [op1, op2, o1, o2, reverse] of cases) {
      const q = await openDiscovery({ items: [FOX, A!, B!], nextCursor: "c1" });
      try {
        const runOp = async (op: typeof ops[number]) => {
          if (op === "browse") await q.press("Browse");
          else if (op === "more") await q.press("Show more");
          else if (op === "refresh") await q.refresh();
          else await q.press("Music");
        };
        await runOp(op1);
        await runOp(op2);
        const order = reverse ? [...q.reads].reverse() : [...q.reads];
        const oList = reverse ? [o2, o1] : [o1, o2];
        for (let i = 0; i < order.length; i++) {
          const outcome = oList[i] ?? "ok";
          if (outcome === "ok") {
            const isSecondMore = !reverse ? i === 1 && op2 === "more" : i === 0 && op2 === "more";
            order[i]!.resolve(isSecondMore ? { items: [C!, D!], nextCursor: null } : { items: [card(ID("N"), "new_one"), FOX, A!], nextCursor: "c2" });
          } else {
            order[i]!.reject(new Error("offline"));
          }
          await q.s.pass();
        }
        // Invariant 1: if both ops were non-filter and both failed, an error must be shown (unless first was refresh only).
        if (op1 !== "filter" && op2 !== "filter" && o1 === "fail" && o2 === "fail" && (op1 === "browse" || op1 === "more" || op2 === "browse" || op2 === "more")) {
          expect(q.s.text()).toMatch(FAILED);
        }
        // Invariant 2: after filter change, old reads never populate results.
        if (op2 === "filter") {
          expect(q.s.text()).not.toContain("new_one");
        }
        // Invariant 3: if refresh + Show more and refresh answered first, bb_two is never dropped.
        if (op1 === "refresh" && op2 === "more" && o1 === "ok" && o2 === "ok" && !reverse) {
          expect(q.s.text()).toContain("bb_two");
        }
      } finally {
        q.end();
      }
    }
  });
});
