// PR #176 review reproduction (F-T-034-21): the server's 120-a-minute profileReads limit against HandleBook.
// Both tests assert the wanted behaviour, so they are red on 5336d471.
import { newOpaqueId, type AccountId } from "@yaarian/shared";

import { ApiError } from "../src/api/errors";
import { HandleBook, UNKNOWN_HANDLE } from "../src/viewmodel/handleBook";

const PROFILE_READS = 120;
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

/** The fixed window of limits.ts: every call counts, call 121 and later answer 429 until the window ends. */
function limitedServer() {
  let count = 0;
  return {
    nextWindow: () => { count = 0; },
    lookup: async (_id: AccountId) => {
      count += 1;
      if (count > PROFILE_READS) throw new ApiError("rate_limited", 429);
      return { handle: "chaiwala" };
    },
  };
}

// useHandles sorts the ids before it asks.
const ids = (n: number) => Array.from({ length: n }, () => newOpaqueId("acct") as AccountId).sort();
const unresolved = (book: HandleBook, all: readonly AccountId[]) => all.filter((id) => book.get(id) === UNKNOWN_HANDLE).length;

async function openRequestsTab(server: ReturnType<typeof limitedServer>, all: readonly AccountId[]) {
  const book = new HandleBook(server.lookup, () => undefined); // a new book per mount, as in useHandles
  book.request(all);
  await flush();
  return book;
}

it("a rate-limited lookup is asked again after the window ends", async () => {
  const server = limitedServer();
  const all = ids(150);
  const book = await openRequestsTab(server, all);
  const first = unresolved(book, all);
  server.nextWindow();
  book.request(all);
  await flush();
  expect({ first, afterWindow: unresolved(book, all) }).toEqual({ first: 30, afterWindow: 0 });
});

it("opening the tab 4 times in a minute with 40 pending requests still shows every handle", async () => {
  const server = limitedServer();
  const all = ids(40);
  const missing: number[] = [];
  for (let open = 0; open < 4; open += 1) missing.push(unresolved(await openRequestsTab(server, all), all));
  expect(missing).toEqual([0, 0, 0, 0]);
});

it("with 150 pending requests, reopening in a fresh window resolves the ones that failed before", async () => {
  const server = limitedServer();
  const all = ids(150);
  const failed = async () => {
    const book = await openRequestsTab(server, all);
    return all.filter((id) => book.get(id) === UNKNOWN_HANDLE);
  };
  const before = await failed();
  server.nextWindow();
  const after = await failed();
  expect(after.filter((id) => before.includes(id))).toHaveLength(0);
});
