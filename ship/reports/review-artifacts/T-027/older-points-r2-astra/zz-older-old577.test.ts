jest.mock("../src/hooks/loaderStore", () => jest.requireActual("./zz-older-fault577"));
import type { ChatMessage } from "@yaarian/shared";

import { ApiError } from "../src/api/errors";
import { LoaderStore } from "../src/hooks/loaderStore";
import { runBlock } from "../src/viewmodel/block";
import { mergeMessages } from "../src/viewmodel/chat";
import { HandleBook, UNKNOWN_HANDLE } from "../src/viewmodel/handleBook";
import { createLatestOnly } from "../src/viewmodel/latestOnly";
import { FRIEND, ME, makeMessage } from "../test-support/fixtures";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("LoaderStore (B1, M8)", () => {
  it("set() clears an earlier load error and its code, so the profile-setup screen can exit", async () => {
    const store = new LoaderStore<string>(async () => {
      throw new ApiError("not_found", 404);
    });
    store.reload();
    await flush();
    expect(store.getSnapshot()).toMatchObject({ errorCode: "not_found", data: null });
    store.set("saved");
    expect(store.getSnapshot()).toEqual({ data: "saved", error: null, errorCode: null, loading: false });
  });

  it("merges a snapshot with a live event that arrived while the request was in flight", async () => {
    const history = deferred<ChatMessage[]>();
    const store = new LoaderStore<ChatMessage[]>(() => history.promise, (loaded, current) => mergeMessages(loaded, current ?? []) as ChatMessage[]);
    store.reload();
    store.set((current) => [...(current ?? []), makeMessage("live", "2026-12-16T12:05:00.000Z", FRIEND)]);
    history.resolve([makeMessage("old", "2026-12-16T12:00:00.000Z", FRIEND)]);
    await flush();
    expect(store.getSnapshot().data?.map((message) => message.text)).toEqual(["hello old", "hello live"]);
  });

  it("without a merge function the snapshot replaces the data", async () => {
    const store = new LoaderStore<number>(async () => 2);
    store.set(1);
    store.reload();
    await flush();
    expect(store.getSnapshot().data).toBe(2);
  });

  it("ignores a superseded response and anything after dispose", async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const store = new LoaderStore<string>(jest.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise));
    store.reload();
    store.reload();
    second.resolve("new");
    await flush();
    first.resolve("old");
    await flush();
    expect(store.getSnapshot().data).toBe("new");
    const third = deferred<string>();
    store.configure(() => third.promise);
    store.reload();
    store.dispose();
    third.resolve("after unmount");
    await flush();
    expect(store.getSnapshot().data).toBe("new");
  });

  it("F-T-027-536: a live event leaves the refusal of an old app to be asked again; a good answer, another error and dispose end it", async () => {
    const load = jest.fn<Promise<string>, []>().mockResolvedValue("good");
    const store = new LoaderStore<string>(load);
    const read = async (silent = false) => {
      store.reload({ silent });
      await flush();
    };
    const refused = async () => {
      load.mockRejectedValueOnce(new ApiError("client_too_old", 403));
      await read();
    };
    const askedAgain = async () => {
      const before = load.mock.calls.length;
      store.reloadRefused();
      await flush();
      return load.mock.calls.length - before;
    };
    await read();
    await refused();
    store.set("live");
    load.mockRejectedValueOnce(new Error("silent"));
    await read(true);
    expect(await askedAgain()).toBe(1);
    expect(await askedAgain()).toBe(0); // the good answer ended it
    await refused();
    load.mockRejectedValueOnce(new Error("shown"));
    await read();
    expect(await askedAgain()).toBe(0);
    await refused();
    store.dispose();
    expect(await askedAgain()).toBe(0);
  });

  it("F-T-027-577: a silent read that finds it gone leaves nothing to ask again", async () => {
    const load = jest.fn<Promise<string>, []>().mockRejectedValueOnce(new ApiError("client_too_old", 403)).mockRejectedValueOnce(new ApiError("not_found", 404)).mockResolvedValue("fallback");
    const store = new LoaderStore<string>(load);
    store.reload();
    await flush();
    store.set("live");
    store.reload({ silent: true });
    await flush();
    expect(store.getSnapshot().errorCode).toBe("not_found");
    store.reloadRefused();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("turns a failure into friendly text, never the raw error", async () => {
    const store = new LoaderStore<string>(async () => {
      throw new Error("secret detail");
    });
    store.reload();
    await flush();
    expect(store.getSnapshot().error).not.toContain("secret");
    expect(store.getSnapshot().errorCode).toBe("internal");
  });

  it("notifies subscribers on every change", async () => {
    const store = new LoaderStore<number>(async () => 1);
    const seen = jest.fn();
    const unsubscribe = store.subscribe(seen);
    store.reload();
    await flush();
    expect(seen).toHaveBeenCalled();
    seen.mockClear();
    unsubscribe();
    store.set(5);
    expect(seen).not.toHaveBeenCalled();
  });
});

describe("runBlock order (item 2)", () => {
  it("runs onBlockStart before the request, and onBlocked only after it succeeded", async () => {
    const order: string[] = [];
    await runBlock({
      onBlockStart: () => order.push("start"),
      block: async () => void order.push("request"),
      onBlocked: () => order.push("blocked"),
    });
    expect(order).toEqual(["start", "request", "blocked"]);
  });

  it("a failed block request still ran onBlockStart first and never reports blocked", async () => {
    const order: string[] = [];
    await expect(
      runBlock({
        onBlockStart: () => order.push("start"),
        block: async () => {
          order.push("request");
          throw new ApiError("network", 0);
        },
        onBlocked: () => order.push("blocked"),
      }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(order).toEqual(["start", "request"]);
  });
});

describe("latest-only requests (m1)", () => {
  it("a response for superseded filters is stale once the filters change", () => {
    const latest = createLatestOnly();
    const browse = latest.begin();
    latest.invalidate(); // the filters changed while the request was in flight
    expect(latest.isCurrent(browse)).toBe(false);
    const next = latest.begin();
    expect(latest.isCurrent(next)).toBe(true);
    expect(latest.isCurrent(browse)).toBe(false);
  });
});

describe("handle book (M9)", () => {
  it("shows the looked-up handle, asks once per id, and never exposes the raw id", async () => {
    const lookup = jest.fn(async () => ({ handle: "chaiwala" }));
    const changed = jest.fn();
    const book = new HandleBook(lookup, changed);
    expect(book.get(FRIEND)).toBe(UNKNOWN_HANDLE);
    book.request([FRIEND, FRIEND]);
    book.request([FRIEND]);
    await flush();
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(book.get(FRIEND)).toBe("chaiwala");
    expect(changed).toHaveBeenCalled();
  });

  it("falls back to a generic name when the profile cannot be read, and does not retry in a loop", async () => {
    const lookup = jest.fn(async () => {
      throw new ApiError("not_found", 404);
    });
    const book = new HandleBook(lookup, jest.fn());
    book.request([ME]);
    await flush();
    book.request([ME]);
    await flush();
    expect(book.get(ME)).toBe(UNKNOWN_HANDLE);
    expect(lookup).toHaveBeenCalledTimes(1);
  });
});
