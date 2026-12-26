// Review only, question 6 (F-T-048-477): a registration that is given up; a fetch that hears the abort, and a deaf one.
import { app, fakes, unfake, jsonResponse, no, sessionOf, KEY } from "./app";
import { mount } from "./mount";

beforeEach(() => fakes());
afterEach(() => { jest.useRealTimers(); unfake(); });
const settle = async () => { for (let n = 0; n < 5; n += 1) await new Promise((r) => setImmediate(r)); };
const step = async (ms: number) => { await jest.advanceTimersByTimeAsync(ms); await settle(); };
const FORM = { handle: "fresh_one", declaredAdult: true, acceptedTerms: true };
const CODE = "ABCDEFGHJKMNPQRS"; // pragma: allowlist secret
const made = (letter: string) => jsonResponse({ ...sessionOf(letter), ageAssurance: "declared" }, 201);

async function begin(answers: ((signal: AbortSignal) => Promise<Response>)[]) {
  const a = await app({ signedIn: false });
  let n = 0;
  a.answers.set("POST /v1/accounts", () => answers[n++]!(a.sent.at(-1)!.signal!));
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
  const s = mount(a.element); await step(20);
  return { a, s };
}
const lateAt = (ms: number, make: () => Response, deaf = true) => (signal: AbortSignal) => new Promise<Response>((good, bad) => {
  setTimeout(() => good(make()), ms);
  if (!deaf) signal.addEventListener("abort", () => bad(new Error("aborted")));
});
const now = (make: () => Response) => async () => make();
const ends = (a: any, letter: string) => a.sent.filter((one: any) => one.line === "DELETE /v1/session" && one.token === sessionOf(letter).sessionToken).length;

test("deaf fetch: the late 201 is not taken, its sign-in is ended once, and the next try is untouched", async () => {
  const { a, s } = await begin([lateAt(12_000, () => made("A")), now(() => made("B"))]);
  void a.auth.register(FORM as never, undefined, CODE); await step(9_900);
  expect(a.auth.getView().busy).toBe(true); void a.auth.register(FORM as never); await step(1); expect(a.count("POST /v1/accounts")).toBe(1); // no second one beside it
  await step(200);
  expect(a.auth.getView()).toMatchObject({ busy: false, state: { kind: "signedOut" } });
  void a.auth.register(FORM as never, undefined, CODE); await step(100);
  expect(a.auth.token()).toBe(sessionOf("B").sessionToken);
  await step(5_000);
  expect([ends(a, "A"), ends(a, "B")]).toEqual([1, 0]);
  expect(a.auth.token()).toBe(sessionOf("B").sessionToken);
  expect(a.disk.data.get(KEY)).toContain(sessionOf("B").sessionToken);
  expect(s.errors).toEqual([]); s.render(null);
});
test("late 201 before the second try, and while the second one is out", async () => {
  for (const second of [now(() => made("B")), lateAt(4_000, () => made("B"))]) {
    const { a, s } = await begin([lateAt(11_000, () => made("A")), second]);
    void a.auth.register(FORM as never); await step(10_100);
    if (second.length === 0) await step(2_000);
    void a.auth.register(FORM as never); await step(6_000);
    expect(a.auth.token()).toBe(sessionOf("B").sessionToken);
    expect([ends(a, "A"), ends(a, "B")]).toEqual([1, 0]);
    s.render(null); jest.useRealTimers();
  }
});
test("late refusals and questions of a given-up registration change nothing", async () => {
  for (const late of [() => no(403, "invitation_required"), () => no(409, "conflict"), () => new Response(JSON.stringify({ error: "conflict" }), { status: 409, headers: { "Existing-Account": "v".repeat(43) } }), () => no(503, "internal")]) {
    const { a, s } = await begin([lateAt(12_000, late)]);
    void a.auth.register(FORM as never, undefined, CODE); await step(10_100);
    const view = JSON.stringify(a.auth.getView()); const drawn = s.text(); const sent = a.sent.length;
    await step(30_000);
    expect(JSON.stringify(a.auth.getView())).toBe(view); expect(s.text()).toBe(drawn); expect(a.sent.length).toBe(sent);
    s.render(null); jest.useRealTimers();
  }
});
test("a fetch that hears the abort: broken off at 10 s, nothing goes out after it", async () => {
  const { a, s } = await begin([lateAt(12_000, () => made("A"), false)]);
  void a.auth.register(FORM as never); await step(9_990); const [one] = a.sent.filter(({ line }) => line === "POST /v1/accounts");
  expect(one!.signal!.aborted).toBe(false); await step(20); expect(one!.signal!.aborted).toBe(true);
  await step(30_000); expect(ends(a, "A")).toBe(0); expect(a.auth.getView().state.kind).toBe("signedOut");
  console.log("said to the person:", a.auth.getView().error);
  s.render(null);
});
