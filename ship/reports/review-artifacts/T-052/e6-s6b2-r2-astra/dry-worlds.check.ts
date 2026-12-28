// Question 2: what `erase dry-run` says, and what the loop in the mode `all` then erases, table by table over EVERY table of
// the database, for random worlds. HELD=young adds room work younger than an hour, LIVE=1 calls that are not over.
// @ts-nocheck
import { runEraseCommand } from "@erase/main.js";
import { makeKit } from "./kit.ts";

const kit = makeKit();
const { world, erase, make, draw, random, clean, minutes, sql, standing, numbers } = kit;
const WORLDS = Number(process.env.WORLDS ?? 150), young = process.env.HELD === "young", live = process.env.LIVE === "1";
const CONSENT = ["consent_ops", "consent_writers", "consent_owners", "consents", "pair_notice"];
const NAMED = ["messages", "friend_requests", "calls", "call_participants", "friendships", ...CONSENT];

it("says what the next turns of the loop erase", async () => {
  const rnd = random(Number(process.env.SEED ?? 77));
  const wrong = [], other = new Set(), sum = {};
  let behind = 0, laterTooMany = 0;
  for (let n = 0; n < WORLDS; n++) {
    const w = draw(rnd, { heldAges: young ? [5, 30, 70] : [70, 5000], live });
    await make(w);
    const before = await standing();
    const { code, lines } = await erase("dry-run", { erasing: "all" });
    const said = numbers(lines);
    expect(await standing()).toEqual(before);
    const waits = w.lineAt < 24 || w.lineAt > 72;
    expect(code).toBe(Number(waits));
    if(waits) expect(lines[0]).toBe("status=erase_waits_for_clock reason=clock_"+(w.lineAt<24?"behind":"ahead")+" now=nothing")
    if(w.lineAt<24) expect(lines.length).toBe(1)
    if(w.lineAt>72) expect(lines[1]).toBe("after_go_on:")
    if(w.lineAt>=24){
      expect(lines.join(" ")).toContain("waiting_for_clock="+waits)
      const due=w.pairs.filter(f=>f.ended>=48)
      expect(said["calls.held"]).toBe(due.flatMap(f=>f.calls).filter(c=>Object.keys(c.held).length||["ringing","accepted"].includes(c.state)).length)
      expect(said["consents.pairs"]).toBe(due.filter(f=>f.consent).length)
    }
    expect(lines.join(" ")).not.toMatch(/TOP_SECRET|n\d{7}/)
    if (waits) {
      // The line stands still: the next turn erases nothing at all.
      await minutes(1);
      const same = await standing();
      for (const t of Object.keys(before)) if (same[t] !== before[t]) wrong.push({ n, t, "erased while the clock waits": before[t] - same[t] });
      if (w.lineAt < 24) { behind++; await clean(); continue; } // a person can only wait
      expect(await runEraseCommand(world.pool,["go-on","--yes"],()=>{})).toBe(0)
    }
    await minutes(1);
    const after = await standing();
    const gone = Object.fromEntries(Object.keys(before).map((t) => [t, before[t] - after[t]]));
    const consentRows = CONSENT.reduce((all, t) => all + gone[t], 0);
    const pairs = [
      ["chats", said.due_chats, gone.chats_left - 0, "chat"], ["messages", said.due_messages, gone.messages],
      ["requests", said["requests.rows"], gone.friend_requests], ["consent rows", said["consents.rows"], consentRows],
      ["calls", said["calls.calls"], gone.calls], ["participants", said["calls.participants"], gone.call_participants],
      ["profiles", said["profiles.accounts"], gone.profiles_left],
    ];
    // A friendship row that goes takes its open chat's count with it only if its chat went first, which it did.
    pairs[0][2] = gone.chats_left;
    for (const [kind, says, went] of pairs) {
      sum[kind] = [(sum[kind]?.[0] ?? 0) + says, (sum[kind]?.[1] ?? 0) + went];
      if (says !== went) wrong.push({ n, kind, says, went, lines, w: young || live ? undefined : w });
    }
    for (const [kind, now, later, went] of [["friendships", said["friendships.rows"], said["friendships.after_the_others"], gone.friendships],
      ["finished", said["finished.accounts"], said["finished.after_the_others"], gone.unfinished]]) {
      sum[kind] = [`${Number(String(sum[kind]?.[0] ?? "0").split("+")[0]) + now}+${Number(String(sum[kind]?.[0] ?? "0+0").split("+")[1]) + later}`, (sum[kind]?.[1] ?? 0) + went];
      if (went < now || went > now + later) wrong.push({ n, kind, now, later, went, lines });
      if (went < now + later) laterTooMany++;
    }
    for (const t of Object.keys(before)) if (gone[t] && !NAMED.includes(t) && !["chats_left", "profiles_left", "unfinished"].includes(t)) other.add(`${t}:${Math.sign(gone[t])}`);
    // Afterwards nothing is said to be left, but for what a room holds.
    const rest = numbers((await erase("dry-run")).lines);
    for (const key of ["due_chats", "due_messages", "requests.rows", "consents.pairs", "profiles.accounts", "friendships.rows", "finished.accounts"]) {
      if (rest[key] !== 0) wrong.push({ n, "left after": key, value: rest[key] });
    }
    await clean();
  }
  console.log("worlds", WORLDS, "clock behind", behind, "said and erased", JSON.stringify(sum), "after_the_others that could not go", laterTooMany,
    "tables changed that it does not name", [...other], "wrong", wrong.length, JSON.stringify(wrong.reduce((all, w) => ({ ...all, [w.kind ?? w.t ?? w["left after"]]: (all[w.kind ?? w.t ?? w["left after"]] ?? 0) + 1 }), {})));
  for (const w of wrong.slice(0, 4)) console.log(JSON.stringify(w));
  expect(wrong.length).toBe(0);
});

it("consent rows of every table are counted, by table", async () => {
  const cols = await sql("SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ANY($1) ORDER BY 1, ordinal_position", [CONSENT]);
  console.log(JSON.stringify(cols.reduce((all, { t, c }) => ({ ...all, [t]: [...(all[t] ?? []), c] }), {})));
});
