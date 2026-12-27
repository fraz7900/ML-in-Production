// Review only (F5f, O): a report is sent, runs out of time, and is sent again from its own open form. The first one's 204 comes
// late, then the second attempt fails. The server accepted one report: one thanks is wished.
import { action, begin, CARD, deferred, end, jsonResponse, live, phoneApp, press, REPORT, type Mounted } from "./saved/remount"; // first: one React for all
import { broken, ok, seenNow, watchThanks } from "./hand";

afterEach(() => end());
void CARD; void jsonResponse;
const systems = ["ios", "android"] as const;
const words = [false, true] as const;
const seconds = ["500", "timeout", "204"] as const;

const type = async (app: Mounted, text: string) => {
  const field = app.drawn().find(({ type: kind, props }) => typeof kind !== "string" && typeof (props as { onChangeText?: unknown }).onChangeText === "function");
  if (field === undefined) throw new Error("no field for the words");
  (field.props as unknown as { onChangeText: (value: string) => void }).onChangeText(text);
  await app.pass();
};

test.each(systems.flatMap((os) => words.flatMap((text) => seconds.map((second) => ({ os, text, second })))))(
  "E1 sent again from the open form ($os, words $text, second $second)",
  async ({ os, text, second }) => {
    begin(os);
    const ears = watchThanks(os);
    const q = await phoneApp();
    await q.chat();
    const posts: ReturnType<typeof deferred<Response>>[] = [];
    q.answers.set(REPORT, () => { const post = deferred<Response>(); posts.push(post); return post.promise; });
    await press(q.app, "Report message");
    await press(q.app, "Harassment");
    if (text) await type(q.app, "he wrote this");
    await press(q.app, "Send report");
    await q.app.pass(31000);
    const line = live(q.app).join(" | ");
    await press(q.app, "Send report");
    const at = [posts.length, ears.said()];
    posts[0]!.resolve(ok());
    await q.app.pass();
    const first = ears.said();
    const waits = action(q.app, "Send report") !== undefined || action(q.app, "Sending…") !== undefined;
    if (second === "timeout") await q.app.pass(31000);
    else { posts[1]!.resolve(second === "500" ? broken() : ok()); await q.app.pass(); }
    await q.app.pass(2000);
    const afterSecond = ears.said();
    if (action(q.app, "Report message") === undefined) await press(q.app, "Back");
    await q.app.pass(2000);
    const out = { os, text, second, line, at, first, formOpen: waits, afterSecond, end: ears.said(), seen: seenNow(q.app) };
    console.log("E1", JSON.stringify(out));
    q.app.unmount();
    expect(at).toEqual([2, 0]);
    // Two answers of 204 may be two thanks (760). One 204 is one.
    if (second !== "204") expect(out.end).toBe(1);
  },
);
