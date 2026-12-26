// Review O, A7u: the late thanks around another form, and "Close" in random orders (F-T-048-579, 690, 691).
import { begin, end, step } from "../opus/hij/phone2";
import { FRIEND } from "../opus/hij/app";
import { SafetyOutbox, callPlace, cardPlace } from "../../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import { EventBus } from "../../../projects/yaarian/apps/mobile/src/events/bus";
import { chat, WORDS, REPORTS } from "../opus/q/eyes";

beforeEach(() => { begin(); jest.spyOn(Math, "random").mockReturnValue(0.3); });
afterEach(() => { end(); });
const THANKS = "Thanks, we received your report.";
type C = Awaited<ReturnType<typeof chat>>;
const count = (c: C) => c.e.texts().filter((one) => one === THANKS).length;
const open = async (c: C, i: number) => { await c.e.tap("Report message", i); await step(650); };
const back = async (c: C) => { await step(650); await c.e.tap("Back"); await step(650); };

test("R1 thanks was drawn and read; another form is opened and closed: is it said a second time?", async () => {
  const c = await chat(); await open(c, 0); await c.e.type(WORDS, "a"); c.t.w.wait.set(REPORTS, 3000); await c.e.tap("Harassment"); await c.e.tap("Send report"); await back(c); await step(3000);
  const first = count(c); await open(c, 1); const beside = count(c); await back(c); const second = count(c); await open(c, 2); await back(c);
  console.log("R1 thanks first", first, "beside the form", beside, "after it closed", second, "after a third form", count(c)); c.done();
});

test("R2 random orders: Close at the card or the call never touches a message's own words; a second Close does nothing", () => {
  const P = FRIEND as never; let seed = 7; const dice = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const places = [[cardPlace("r1"), "profile\0"], [callPlace("c1"), "call\0"]] as const; const messages = ["chat\0m1", "chat\0m2"];
  for (let run = 0; run < 4000; run += 1) {
    const o = new SafetyOutbox({ block: jest.fn(), report: jest.fn() } as never, new EventBus()); const own = new Map<string, string>(); let shown = [false, false];
    for (let k = 0; k < 14; k += 1) {
      const i = dice(2); const [place, scope] = places[i]!; const act = dice(5); const words = dice(6) === 0 ? "" : `w${dice(3)}`;
      if (act <= 1) { o.setDraftFor(P, messages[i]!, words); own.set(messages[i]!, words); }
      if (act === 2) { shown[i] = true; o.setDraftFor(P, scope, words); }
      if (act === 3) shown[i] = true;
      shown.forEach((on, j) => { if (on) o.draftShownAt(P, places[j]![0], places[j]![1]); });
      if (act === 4) { const was = o.draftFor(P, scope); const drawn = shown[i]; shown[i] = false; o.giveUpDraft(P, place); if (drawn && was !== "" ) expect(o.draftFor(P, scope)).toBe("");
        const before = [o.draft(P), ...messages.map((m) => o.draftFor(P, m)), ...places.map(([, s]) => o.draftFor(P, s))]; o.giveUpDraft(P, place); expect([o.draft(P), ...messages.map((m) => o.draftFor(P, m)), ...places.map(([, s]) => o.draftFor(P, s))]).toEqual(before); }
      for (const [m, w] of own) expect(o.draftFor(P, m)).toBe(w);
    }
    o.close(); expect(messages.map((m) => o.draftFor(P, m)).join("") + o.draft(P)).toBe("");
  }
});
