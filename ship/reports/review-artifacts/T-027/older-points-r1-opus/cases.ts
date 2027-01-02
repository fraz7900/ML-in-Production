// Reviewer O, round 1 of app-older-points. Composed behind the harness of unfriend.test.ts by compose.py.
const HISTORY = `GET /v1/friendships/${FRIENDSHIP}/messages`;
const POST = `POST /v1/friendships/${FRIENDSHIP}/messages`;
const failed = () => jsonResponse({ error: "internal" }, 503);
const ok = () => new Response(null, { status: 204 });
const NEW_FOX = { ...FOX, id: "fshp_HHHHHHHHHHHHHHHHHHHHHH" };
type A = Awaited<ReturnType<typeof app>>;
// Four answers with four different lines.
const LINES = [
  { status: 429, error: "rate_limited" }, { status: 409, error: "not_friends" }, { status: 409, error: "not_accepted" }, { status: 409, error: "ring_expired" },
] as const;
const line = (at: number) => errorText(LINES[at]!.error as never);
const orders = (items: number[]): number[][] =>
  items.length < 2 ? [items] : items.flatMap((one) => orders(items.filter((other) => other !== one)).map((rest) => [one, ...rest]));
const sendHeld = async (a: A, at: number, good: boolean) => {
  const go = a.held(POST, () => good
    ? jsonResponse(makeMessage(`m${at}`, `2026-12-27T00:00:0${at}.000Z`, ME))
    : jsonResponse({ error: LINES[at]!.error }, LINES[at]!.status));
  await a.type(`words ${at}`);
  await a.press("Send");
  return go;
};

/** All sends start, then settle in every order with every outcome. The line shown is that of the failure that was heard last. */
async function everyOrder(count: number, rule: "own" | "newest"): Promise<string[]> {
  const a = await app();
  const wrong: string[] = [];
  const numbers = Array.from({ length: count }, (_, at) => at);
  for (const order of orders(numbers)) {
    for (let bits = 0; bits < 2 ** count; bits += 1) {
      await a.open();
      const go: (() => void)[] = [];
      for (const at of numbers) go.push(await sendHeld(a, at, (bits & (1 << at)) !== 0));
      let shown: { line: number; needs: number } | null = null;
      let story = "";
      for (const at of order) {
        go[at]!();
        await a.shown.pass(20);
        const good = (bits & (1 << at)) !== 0;
        story += ` ${at + 1}${good ? "+" : "-"}`;
        if (!good) shown = { line: at, needs: rule === "own" ? at : Math.max(at, shown?.needs ?? -1) };
        else if (shown !== null && at > shown.needs) shown = null;
        const seen = numbers.filter((one) => a.text().includes(line(one)));
        const want = shown === null ? [] : [shown.line];
        if (JSON.stringify(seen) !== JSON.stringify(want)) { wrong.push(`${story}: shown ${seen.map((one) => one + 1)} wanted ${want.map((one) => one + 1)}`); break; }
      }
      await a.press("Back");
    }
  }
  a.shown.unmount();
  return wrong;
}

describe("sends", () => {
  it("O1: three sends, every order and outcome", async () => {
    expect(await everyOrder(3, "newest")).toEqual([]);
  }, 120_000);
  it("O2: four sends, every order and outcome", async () => {
    const wrong = await everyOrder(4, "newest");
    console.info("SEEN O2", wrong.length, JSON.stringify(wrong.slice(0, 12)));
    expect(wrong).toEqual([]);
  }, 400_000);
  it("O3: after the line was taken by opening the question, an older failure's line goes with a good send started after it", async () => {
    const a = await app();
    await a.open();
    const one = await sendHeld(a, 0, false);
    const two = await sendHeld(a, 1, true);
    (await sendHeld(a, 2, false))();
    await a.shown.pass(50);
    expect(a.text()).toContain(line(2));
    a.held(REMOVE, () => jsonResponse({ error: "conflict" }, 409))();
    await a.remove(); // takes the line
    expect(a.text()).not.toContain(line(2));
    one();
    await a.shown.pass(50);
    expect(a.text()).toContain(line(0));
    two();
    await a.shown.pass(50);
    expect(a.text()).not.toContain(line(0));
    a.shown.unmount();
  });
  it("O4: a chat left and opened again begins with no line and with its own numbers", async () => {
    const a = await app();
    await a.open();
    const old = await sendHeld(a, 0, false);
    (await sendHeld(a, 1, false))();
    await a.shown.pass(50);
    await a.press("Back");
    await a.open();
    expect(a.text()).not.toContain(line(1));
    (await sendHeld(a, 2, false))();
    await a.shown.pass(50);
    old();
    await a.shown.pass(50);
    expect(a.text()).toContain(line(2));
    expect(a.text()).not.toContain(line(0));
    (await sendHeld(a, 3, true))();
    await a.shown.pass(50);
    expect(a.text()).not.toContain(line(2));
    a.shown.unmount();
  });
});

describe("friends", () => {
  /** The failure on Friends became the plain words, with a list asked for before them still out. */
  const words = async (a: A, older: unknown[], removal: () => Response = failed) => {
    await a.open();
    const answer = a.held(REMOVE, removal);
    await a.remove();
    await a.press("Back");
    const missing = a.held(LIST, () => jsonResponse({ items: [OWL] }));
    if (removal === failed) answer();
    await a.shown.pass(removal === failed ? 100 : SAFETY_ANSWER_LIMIT_MS);
    const late = a.held(LIST, () => jsonResponse({ items: older }));
    await a.catchUp();
    missing();
    await a.shown.pass(100);
    expect(a.text()).toContain(REMOVED);
    return { late, answer };
  };
  it("O5: the older list shows no row, a newer one brings the row, the chat and the late success's words", async () => {
    const a = await app();
    const { late, answer } = await words(a, [FOX, OWL], ok);
    late();
    await a.shown.pass(100);
    expect(a.text()).toContain(REMOVED);
    expect(a.buttons("calm_fox")).toEqual([]);
    expect(removalsOf(a.own).get(FRIENDSHIP as never)?.said).toBe(true);
    a.good(LIST, { items: [FOX, OWL] });
    await a.catchUp();
    expect(a.buttons("calm_fox")).toHaveLength(1);
    expect(a.text()).not.toContain(REMOVED);
    expect(removalsOf(a.own).get(FRIENDSHIP as never)?.said).toBe(false);
    await a.open();
    expect(a.text()).toContain("hello abc");
    answer();
    await a.shown.pass(200);
    expect(a.text()).toContain(REMOVED);
    expect(a.buttons("calm_fox")).toEqual([]);
    a.shown.unmount();
  });
  it("O6: the older list with a new friendship with that person shows it, keeps the old mark, and the late success is silent", async () => {
    const a = await app();
    const { late, answer } = await words(a, [NEW_FOX, OWL], ok);
    late();
    await a.shown.pass(100);
    expect(a.buttons("calm_fox")).toHaveLength(1);
    expect(a.text()).not.toContain(REMOVED);
    expect(removalsOf(a.own).get(FRIENDSHIP as never)?.said).toBe(true);
    a.good(LIST, { items: [NEW_FOX, OWL] }); // what the read after the success is answered with
    answer();
    await a.shown.pass(200);
    expect(a.text()).not.toContain(REMOVED);
    expect(a.buttons("calm_fox")).toHaveLength(1);
    a.shown.unmount();
  });

  /** A seeded walk over lists, removals, tabs and answers in any order. */
  const walk = async (seed: number) => {
    let state = seed * 7919 + 17;
    const dice = (sides: number) => ((state = (state * 1103515245 + 12345) % 2147483648), Math.floor((state / 2147483648) * sides));
    const a = await app();
    const waiting: { asked: number; fox: boolean; go: () => void }[] = [];
    const removing: { go: () => void; good: boolean }[] = [];
    let asked = 0;
    let publishes = 0;
    let removed = false;
    let excuse = true;
    let had = false;
    const story: string[] = [];
    subscribeRemovals(a.own, () => void (publishes += 1));
    for (let step = 0; step < 45; step += 1) {
      const onFriends = a.buttons("quiet_owl").length === 1;
      const inChat = a.buttons("Back").length > 0;
      const before = publishes;
      const act = dice(8);
      if (act <= 1) {
        const fox = dice(2) === 1;
        const id = (asked += 1);
        story.push(`ask ${id} ${fox ? "fox" : "-"}`);
        const go = a.held(LIST, () => jsonResponse({ items: fox ? [FOX, OWL] : [OWL] }));
        waiting.push({ asked: id, fox, go });
        await a.catchUp();
      } else if (act <= 3 && waiting.length > 0) {
        const [one] = waiting.splice(dice(waiting.length), 1);
        story.push(`list ${one!.asked}`);
        if (one!.fox) excuse = true;
        one!.go();
      } else if (act === 4 && onFriends && a.buttons("calm_fox").length === 1) {
        story.push("open");
        await a.open();
      } else if (act === 5 && inChat) {
        const link = a.shown.find("link", ({ props }) => props.label === "Remove friend" && props["kind"] === "link");
        if (link.props["disabled"] !== true) {
          const good = dice(3) === 0;
          story.push(`remove ${good}`);
          removing.push({ good, go: a.held(REMOVE, good ? ok : failed) });
          excuse = true;
          await a.remove();
        } else {
          story.push("back");
          await a.press("Back");
        }
      } else if (act === 6 && removing.length > 0) {
        const one = removing.shift()!;
        story.push(`answer ${one.good}`);
        if (one.good) removed = true;
        one.go();
      } else if (act === 7 && !inChat) {
        story.push("tabs");
        await a.tab("Settings");
        if (dice(2) === 0) await a.shown.pass(50);
        await a.tab("Friends");
      }
      await a.shown.pass(100);
      const text = a.text();
      const row = a.buttons("calm_fox").length;
      const has = text.includes(REMOVED);
      const entry = removalsOf(a.own).get(FRIENDSHIP as never);
      const at = `seed ${seed}: ${story.join(", ")}`;
      if (row > 0 && has) throw new Error(`row beside the words; ${at}`);
      if (row > 0 && entry?.said) throw new Error(`said and shown; ${at}`);
      if (removed && entry?.done && row > 0) throw new Error(`removed and shown; ${at}`);
      if (has && !had && !excuse) throw new Error(`said twice; ${at}`);
      if (has && !had) excuse = false;
      had = has;
      if (publishes - before > 12) throw new Error(`loop ${publishes - before}; ${at}`);
    }
    // A list asked for now, the newest of all, decides: a friend that it holds and that was not removed is there.
    const done = removalsOf(a.own).get(FRIENDSHIP as never)?.done === true;
    a.good(LIST, { items: [FOX, OWL] });
    if (a.buttons("Back").length > 0) await a.press("Back");
    await a.catchUp();
    await a.shown.pass(200);
    const rows = a.buttons("calm_fox").length;
    a.shown.unmount();
    if (rows !== (done ? 0 : 1)) throw new Error(`hidden or back: rows ${rows} done ${done}; seed ${seed}: ${story.join(", ")}`);
    return { done, said: story.length };
  };
  it("O7: 150 seeded walks", async () => {
    const wrong: string[] = [];
    let done = 0;
    for (let seed = 1; seed <= 150; seed += 1) {
      try {
        if ((await walk(seed)).done) done += 1;
      } catch (failure) {
        wrong.push((failure as Error).message.slice(0, 900));
      }
    }
    console.info("SEEN O7", "removed in", done, "wrong", wrong.length, JSON.stringify(wrong.slice(0, 4)));
    expect(wrong).toEqual([]);
    expect(done).toBeGreaterThan(5);
  }, 400_000);
});

describe("the refusal of an old app", () => {
  const { LoaderStore } = require("../src/hooks/loaderStore") as typeof import("../src/hooks/loaderStore");
  const { ApiError } = require("../src/api/errors") as typeof import("../src/api/errors");
  const old = () => new ApiError("client_too_old", 403);
  const settle = async () => { for (let turn = 0; turn < 6; turn += 1) await Promise.resolve(); };
  const made = () => {
    const out: { ok: (value: string) => void; no: (why: unknown) => void }[] = [];
    const store = new LoaderStore<string>(() => new Promise<string>((ok, no) => void out.push({ ok, no })));
    const again = () => { const before = out.length; store.reloadRefused(); return out.length - before; };
    return { store, out, again };
  };
  it("O8: overlap: an older good answer after a refusal, a silent failure after it, a second refusal", async () => {
    const a = made();
    a.store.reload(); a.store.reload();
    a.out[1]!.no(old()); await settle();
    expect(a.store.getSnapshot().error).toBeNull();
    a.out[0]!.no(new Error("x")); await settle();
    expect(a.store.getSnapshot().errorCode).toBe("internal"); // the newest settled one of the two that is shown
    expect(a.again()).toBe(0);
    const b = made();
    b.store.reload(); b.out[0]!.ok("data"); await settle();
    b.store.reload(); b.store.reload({ silent: true });
    b.out[1]!.no(old()); await settle();
    b.out[2]!.no(new Error("silent")); await settle();
    expect(b.store.getSnapshot().errorCode).toBe("client_too_old");
    b.store.set("live");
    expect(b.again()).toBe(1);
    b.out[3]!.ok("new"); await settle();
    expect(b.again()).toBe(0);
  });
  it("O9: dispose, late answers and a store used again", async () => {
    const a = made();
    a.store.reload(); a.out[0]!.no(old()); await settle();
    a.store.reload(); a.store.dispose();
    a.out[1]!.no(old()); await settle();
    expect(a.again()).toBe(0);
    a.store.reload(); a.out[2]!.no(old()); await settle();
    expect(a.again()).toBe(1);
  });
  it("O10: a chat that a silent read found gone is not read again", async () => {
    const a = made();
    a.store.reload(); a.out[0]!.ok("data"); await settle();
    a.store.reload(); a.out[1]!.no(old()); await settle();
    a.store.set("live");
    a.store.reload({ silent: true }); a.out[2]!.no(new ApiError("not_found", 404)); await settle();
    expect(a.store.getSnapshot().errorCode).toBe("not_found");
    expect(a.again()).toBe(0);
  });
  it("O11: the same on the screen, while my removal runs", async () => {
    const { UpdateNotice } = require("../src/session/updateNotice") as typeof import("../src/session/updateNotice");
    const follows = new UpdateNotice(async () => undefined);
    const s = server();
    const session = sessionOf("A");
    const shown = mount(React.createElement(SignedInApp, { api: s.api, session, wsOrigin: "wss://api.example.test", onSignOut: () => undefined, follows }));
    await shown.pass(100);
    s.held(HISTORY, () => jsonResponse({ error: "client_too_old" }, 403))();
    tap(shown, "calm_fox");
    follows.refused();
    await shown.pass(100);
    mockSockets.at(-1)!.onEvent({ type: "chat.message", message: makeMessage("late", "2026-12-25T00:00:00.000Z", FRIEND) });
    await shown.pass(100);
    s.held(REMOVE, ok);
    tap(shown, "Remove friend");
    await shown.pass(1000);
    tap(shown, "Remove friend");
    await shown.pass(20);
    s.no(HISTORY, 404);
    s.no(LIST, 503);
    mockSockets.at(-1)!.onStatus("open");
    await shown.pass(200);
    const reads = s.sent(HISTORY).length;
    const before = shown.text();
    await follows.counting(async () => undefined);
    await shown.pass(200);
    console.info("SEEN O11", "state", follows.getState(), "history reads", reads, "->", s.sent(HISTORY).length, "generic line", before.includes(errorText("not_found")), "->", shown.text().includes(errorText("not_found")), "old line", before.includes(errorText("client_too_old")), "->", shown.text().includes(errorText("client_too_old")));
    expect(s.sent(HISTORY)).toHaveLength(reads);
    shown.unmount();
  });
});
