import { ApiClient } from "../src/api/client";

/** The panel with the app's real ApiClient over a fetch that behaves as Expo's: an abort rejects a waiting request and a waiting body. */
async function withClient() {
  const w = await world();
  w.a.stop();
  type Mode = "yes" | "hang" | "hangBody" | "gone" | "proxy404" | "down" | "busy" | "extraKey";
  let mode: Mode = "yes";
  const asked: { url: string; method: string; at: number }[] = [];
  let out = 0;
  let most = 0;
  const started = Date.now();
  const reply = (status: number, body: unknown) => ({ ok: status < 300, status, headers: new Headers(), text: async () => (typeof body === "string" ? body : JSON.stringify(body)) }) as unknown as Response;
  const fetchImpl = (async (url: string, init: { method: string; signal?: AbortSignal }) => {
    asked.push({ url, method: init.method, at: Math.round((Date.now() - started) / 1_000) });
    most = Math.max(most, (out += 1));
    const aborted = new Promise<never>((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    aborted.catch(() => undefined);
    const now = mode;
    try {
      if (now === "hang") return await aborted;
      if (now === "down") throw new TypeError("Network request failed");
      if (now === "gone") return reply(404, { error: "not_found" });
      if (now === "proxy404") return reply(404, "<html>not here</html>");
      if (now === "busy") return reply(503, { error: "internal" });
      const yes = { friendshipId: FRIENDSHIP, mine: true, mutual: true, warmedUp: true };
      if (now === "hangBody") return { ...reply(200, yes), ok: true, status: 200, text: () => aborted } as unknown as Response;
      return reply(200, now === "extraKey" ? { ...yes, later: 1 } : yes);
    } finally {
      out -= 1;
    }
  }) as unknown as typeof fetch;
  const client = new ApiClient({ baseUrl: "http://127.0.0.1:3000", getToken: () => "token", fetchImpl } as never);
  const panel = createCallPanel({ api: client, runtime: w.a.runtime, friendship: w.a.friendship });
  const stop = panel.start();
  await settle();
  return { w, panel, stop, asked, set: (next: Mode) => (mode = next), most: () => most, view: () => panel.getSnapshot() };
}

test("the real client: one GET to the consent path, then Call; an unknown key in the answer does not matter", async () => {
  const p = await withClient();
  expect(p.asked[0]).toMatchObject({ url: `http://127.0.0.1:3000/v1/friendships/${FRIENDSHIP}/call-consent`, method: "GET" });
  expect(p.view().canCall).toBe(true);
  p.set("extraKey");
  await wait(4);
  expect(p.view()).toMatchObject({ canCall: true, refused: false });
  p.stop();
});

test.each(["hang", "hangBody"] as const)("%s: cancelled after 15 s, one at a time, and it recovers", async (mode) => {
  const p = await withClient();
  p.set(mode);
  await wait(4);
  const before = p.asked.length;
  await wait(12);
  expect(p.asked.length).toBe(before); // still the same one
  await wait(8);
  expect(p.asked.length).toBe(before + 1);
  p.set("yes");
  await wait(20);
  expect(p.view()).toMatchObject({ canCall: true, checking: null });
  expect(p.most()).toBe(1);
  p.stop();
});

test("only the server's own not_found takes Call away; a cut cable, a busy server or a proxy's page does not", async () => {
  const p = await withClient();
  for (const mode of ["down", "busy", "proxy404"] as const) {
    p.set(mode);
    await wait(7);
    expect([mode, p.view().canCall, p.view().refused]).toEqual([mode, true, false]);
  }
  p.set("gone");
  await wait(4);
  expect(p.view()).toMatchObject({ canCall: false, refused: true });
  p.stop();
});

test("after a call that ended while the cable is out: it says that it is still checking, and recovers", async () => {
  const p = await withClient();
  await connect(p.w);
  p.set("down");
  p.w.a.end();
  await wait(1);
  p.w.a.close();
  expect(p.view()).toMatchObject({ canCall: false, checking: "yes" });
  await wait(12);
  expect(p.view()).toMatchObject({ canCall: false, checking: "long" });
  p.set("yes");
  await wait(4);
  expect(p.view()).toMatchObject({ canCall: true, checking: null });
  p.stop();
});
