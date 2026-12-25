// Builds random2.test.ts from round 1's driver: texts that stay long, sleep, a server that closes late, the microphone.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
let text = readFileSync(process.argv[2], "utf8");
const swap = (from, to) => {
  if (text.split(from).length !== 2) throw new Error(`not exactly once: ${from}`);
  text = text.replace(from, () => to);
};

swap(`import { overlayShown } from "../src/viewmodel/callUi";`,
  `import { overlayShown } from "../src/viewmodel/callUi";
import { createAsking } from "../src/viewmodel/practiceAsk";
import { createPracticeCard } from "../src/viewmodel/practiceCard";`);
swap(`  const flaky = rand() < 0.6 ? 0.2 : 0;`,
  `  const flaky = rand() < 0.6 ? 0.2 : 0;
  /** How soon a text is closed; how long the server really keeps a request (its length says 60 s). */
  const closes = pick([0.08, 0.004, 0.001]);
  const life = pick([60_000, 60_000, 95_000]);
  const heardAt = new Map<string, number>();
  let deaf = false;`);
swap(`  const publish = (event: object) => later(rand() * 1500, () => {
    if (`, `  const publish = (event: object) => deaf ? undefined : later(rand() * 1500, () => {
    if (`);
swap(`if (request !== undefined) known.add(request.id);`,
  `if (request !== undefined) { known.add(request.id); if (!heardAt.has(request.id)) heardAt.set(request.id, clock.now()); wordAt.set(request.id, clock.now()); }`);
// What the app was really told, and when: a card past its length may be drawn only on a word of the last second.
swap(`      return reply("list", () => ({ items:`, `      return told(() => reply("list", () => ({ items:`);
swap(`.map((r) => (known.add(r.id), viewReq(r))) }));`, `.map((r) => (known.add(r.id), viewReq(r))) })));`);
swap(`        const sent = reply("one", () => viewReq(reqs.get(id)!));`, `        const sent = told(() => reply("one", () => viewReq(reqs.get(id)!)));`);
swap(`  const getProfile = (id: string) => {`, `  const wordAt = new Map<string, number>();
  function told<T>(ask: () => Promise<T>): Promise<T> {
    const sent = ask();
    void sent.then((out) => {
      const items = ((out as { items?: Req[] }).items ?? [out]) as Req[];
      for (const { id, status } of items) if (status === "pending") { wordAt.set(id, clock.now()); if (!heardAt.has(id)) heardAt.set(id, clock.now()); }
    }, () => undefined);
    return sent;
  }
  const getProfile = (id: string) => {`);
swap(`      count(\`card drawn after \${coveredBy}\`);`, `      count(\`card drawn after \${coveredBy}\`);
      if (clock.now() - (heardAt.get(id) ?? clock.now()) > 61_000) {
        count("an old card drawn");
        if (clock.now() - (wordAt.get(id) ?? -Infinity) > 1_000) bad.push(\`an old card drawn on an old word after \${coveredBy}\`);
      }`);
swap(`later(60_000, () => { if (o.status === "pending") { o.status = "closed"; tellReq(o); } });`,
  `later(life, () => { if (o.status === "pending") { o.status = "closed"; tellReq(o); } });`);
swap(`calls: { controller } as CallRuntime,`, `calls: { controller, requestMicrophone } as unknown as CallRuntime,`);
swap(`  const practice = practiceRuntimeFor(`,
  `  /** The phone's question: mostly known, else answered by the person, late, never, or it fails. */
  let mic: "granted" | "denied" | "none" = "none";
  let questions = 0;
  const knownAnswer = rand() < 0.4;
  const requestMicrophone = (): Promise<"granted" | "denied"> => {
    questions += 1;
    if (questions > 1) bad.push("two questions of the phone at once");
    count("question");
    return new Promise<"granted" | "denied">((done, fails) => {
      const what = knownAnswer ? 0 : rand();
      if (what > 0.97) return count("question never answered");
      later(what < 0.4 ? 5 : 70_000 * rand() * rand(), () => {
        questions -= 1;
        if (what > 0.94) { mic = "denied"; return fails(new Error("x")); }
        mic = what > 0.8 ? "denied" : "granted";
        done(mic);
      });
    });
  };
  const practice = practiceRuntimeFor(`);
swap(`  const overlay = () => overlayShown(controller.snapshot());`,
  `  const overlay = () => overlayShown(controller.snapshot());
  let seq = 0;
  let face = "";
  let faceSince = 0;
  const look2 = () => {
    const a = practice.answer.snapshot();
    const now = JSON.stringify([a.card?.id, a.inCall]);
    if (now !== face) { face = now; seq += 1; faceSince = clock.now(); }
  };
  practice.answer.subscribe(look2);
  let tapped: { id: string; seq: number; at: number } | null = null;
  const model = createPracticeCard({ ...practice.answer, yes: (id) => {
    count("yes through the microphone");
    if (tapped === null || tapped.id !== id) bad.push("a yes nobody tapped");
    else {
      if (tapped.seq !== seq) bad.push("a yes for a card that has changed since the tap");
      if (clock.now() - tapped.at > 60_000) bad.push("a yes over 60 s after the tap");
    }
    if (mic !== "granted") bad.push("a yes without the microphone");
    if (overlay()) bad.push("a yes under a call");
    if (phase !== "run") bad.push("a yes after sign-out began");
    if (practice.answer.snapshot().card?.id !== id) bad.push("a yes for a card that is not shown");
    if (overAt.has(id) && clock.now() - overAt.get(id)! > 12_000) count("a yes for a request long dead");
    yeses.add(id);
    count("yes");
    practice.answer.yes(id);
  } }, clock.setTimer);
  let stopModel = model.start();
  let profileOpen = true;
  let askTap = 0;
  const asking = createAsking({ microphone: practice.microphone, ask: (choice) => {
    count("ask through the microphone");
    if (mic !== "granted") bad.push("an ask without the microphone");
    if (!profileOpen) bad.push("an ask after the profile was left");
    if (clock.now() - askTap > 60_000) bad.push("an ask over 60 s after the tap");
    return practice.ask(choice);
  } });
  let leave = asking.start();`);
swap(`      practice.ask({ to: pick(people) as never, name: "", language: "ur", promptId: "practice_short" } as never);`,
  `      if (!askBusy) {
        askBusy = true;
        askTap = clock.now();
        void asking.tap({ to: pick(people) as never, name: "", language: "ur", promptId: "practice_short" } as never)
          .then((what) => { askBusy = false; count(\`tap: \${what}\`); });
      }`);
swap(`  const step = () => {`, `  let askBusy = false;
  const step = () => {`);
swap(`{ yeses.add(a.card.id); count("yes"); practice.answer.yes(a.card.id); }`,
  `{
      const v = model.get();
      if (v.kind !== "card" || v.requestId !== a.card.id) bad.push("the card shown is not the runtime's");
      if (!tapOut) {
        if (clock.now() - faceSince < 1_000) count("tap in the first second");
        else tapped = { id: a.card.id, seq, at: clock.now() };
      }
      model.yes(a.card.id);
    }`);
swap(`r >= 0.40 && r < 0.48 && a.text !== null) practice.answer.dismiss(a.answering!);`,
  `r >= 0.40 && r < 0.40 + closes && a.text !== null) practice.answer.dismiss(a.answering!);
    else if (r >= 0.90 && r < 0.906) {
      count("asleep");
      deaf = rand() < 0.5;
      clock.skip(200_000 * rand());
      clock.advance(0);
      deaf = false;
      practice.foreground();
      const c2 = practice.answer.snapshot().card;
      if (c2 !== null && clock.now() - (heardAt.get(c2.id) ?? clock.now()) > 70_000) bad.push("an old card stands on return");
    } else if (r >= 0.91 && r < 0.92) { leave(); profileOpen = false; }
    else if (r >= 0.92 && r < 0.95 && !profileOpen && !askBusy) { leave = asking.start(); profileOpen = true; }`);
swap(`  const readsOut = new Map<string, number>();`, `  const tapOut = false;
  const readsOut = new Map<string, number>();`);
swap(`    phase = "finish";`, `    phase = "finish";
    if (rand() < 0.5) stopModel();`);
swap(`      if (c.phase === "ended") controller.dismiss(c.gen);
      if (c.phase === "incomingRinging")`, `      const text = practice.answer.snapshot();
      if (i % 25 === 24 && text.text !== null) practice.answer.dismiss(text.answering!);
      if (c.phase === "ended") controller.dismiss(c.gen);
      if (c.phase === "incomingRinging")`);
// A call made shortly before or while the app slept is over on the server when it wakes: neither join nor End is owed.
swap(`      clock.skip(200_000 * rand());`, `      const from = clock.now();
      clock.skip(200_000 * rand());
      sleeps.push([from, clock.now()]);`);
swap(`  let deaf = false;`, `  let deaf = false;
  const sleeps: [number, number][] = [];
  const slept = (at: number) => sleeps.some(([from, to]) => from <= at + 35_000 && to >= at - 1_000);`);
swap(`if (!connected.has(c.id) && e === 0`, `if (!slept(c.at) && !connected.has(c.id) && e === 0`);
writeFileSync(join(here, "random2.test.ts"), text);
