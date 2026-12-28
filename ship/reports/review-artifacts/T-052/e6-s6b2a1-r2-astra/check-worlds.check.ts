// Questions 3 and 6: `erase check` against a model in JavaScript, over random worlds, in the three modes, with real rows for
// every number: due, late, oldest_hours, waiting_for_room, the days, the result and the exit code. And against the log words.
// @ts-nocheck
import { makeKit } from "./kit.ts";

const kit = makeKit();
const { erase, make, model, draw, random, clean, minutes, sql } = kit;
const WORLDS = Number(process.env.WORLDS ?? 150);

it("says of random worlds what the README's words say", async () => {
  const rnd = random(Number(process.env.SEED ?? 1880));
  const wrong = [], seen = {};
  const see = (key, n) => { seen[key] = (seen[key] ?? 0) + (n ? 1 : 0); };
  for (let n = 0; n < WORLDS; n++) {
    const world = draw(rnd, { heldAges: [5, 55, 70, 5000], live: true });
    await make(world);
    const m = model(world);
    const oldest = (k) => m[k].oldest === null ? "none" : m[k].oldest.toFixed(1);
    const days = {};
    for (const p of m.gone) {
      const day = new Date(Date.now() - p.h * 3_600_000 + 720 * 3_600_000).toISOString().slice(0, 10);
      days[day] = (days[day] ?? 0) + 1;
    }
    for (const mode of ["off", "chats", "all"]) {
      const late = m.chats.late + m.accounts.late + (mode === "all" ? m.requests.late + m.consents.late + m.calls.late : 0) > 0;
      const lines = [
        `due=${m.chats.due} late=${m.chats.late} old_hashes=0 waiting_for_clock=${world.lineAt < 24 || world.lineAt > 72} oldest_hours=${oldest("chats")}`,
        `erasing=${mode}`,
        `kind=requests due=${m.requests.due} late=${m.requests.late} oldest_hours=${oldest("requests")}`,
        `kind=consents due=${m.consents.due} late=${m.consents.late} oldest_hours=${oldest("consents")}`,
        `kind=calls due=${m.calls.due} late=${m.calls.late} waiting_for_room=${m.waiting} oldest_hours=${oldest("calls")}`,
        `kind=profiles due=${m.profiles.due} oldest_hours=${oldest("profiles")}`,
        `kind=friendships due=${m.friendships}`,
        `kind=accounts due=${m.accounts.due} late=${m.accounts.late} oldest_hours=${oldest("accounts")}`,
        ...Object.keys(days).sort().map((day) => `account_day=${day} accounts=${days[day]}`),
        `result=${late ? "late" : "ok"}`,
      ];
      const said = await erase("check", { erasing: mode });
      const got = [said.lines[0].replace(/^clock=\S+ line=\S+ would_move_hours=\S+ /, ""), ...said.lines.slice(1)];
      if (JSON.stringify(got) !== JSON.stringify(lines) || said.code !== (late ? 1 : 0)) wrong.push({ n, mode, code: said.code, got, lines });
      if (mode === "all") for (const k of ["chats", "requests", "consents", "calls", "profiles", "accounts"]) {
        see(`${k}.due`, m[k].due); see(`${k}.late`, m[k].late); see(`${k}.oldest`, m[k].oldest);
      }
      if (mode === "all") { see("waiting", m.waiting); see("friendships", m.friendships); see("ok", !late); see("late", late); }
      if (mode === "all") { // the same answer as the loop's log word, asked of the same rows
        const words = await minutes(1);
        const word = words.includes("erase_late"), room = words.includes("erase_waits_for_room");
        // The loop moves the line before it looks, unless the clock waits; `check` reads the line as it is stored.
        const moved = model(world, { counted: world.lineAt <= 72 }).waiting;
        expect([said.code, said.lines.at(-1)], `world ${n}`).toEqual([Number(word), word ? "result=late" : "result=ok"]);
        if (word !== late || room !== moved > 0) wrong.push({ n, words, late, waiting: m.waiting, moved, lineAt: world.lineAt });
        if (moved > 0 && m.waiting === 0) see("room word only after the line moved", 1);
      }
    }
    await clean();
  }
  console.log("worlds", WORLDS, "in how many a number was above zero", JSON.stringify(seen), "wrong", wrong.length);
  for (const w of wrong.slice(0, 5)) console.log(JSON.stringify(w, null, 1));
  expect(wrong.length).toBe(0);
});

it("counts an old hash and a held session of nothing else", async () => {
  const rnd = random(3);
  const world = draw(rnd);
  await make({ ...world, pairs: [], requests: [], people: [{ id: "hash_a", state: "asked", hours: 100, gone: 100 }] });
  const digest = "sha256(convert_to('x', 'UTF8'))";
  const type = (await sql("SELECT data_type FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'account_erasures' AND column_name = 'sign_in_hash'"))[0].data_type;
  const value = type === "bytea" ? digest : `encode(${digest}, 'hex')`;
  for (const [minutesAgo, old] of [[59, 0], [61, 1]]) {
    await sql(`UPDATE account_erasures SET sign_in_hash = ${value}, sign_in_kept_until = now() - make_interval(mins => $1::int)`, [minutesAgo]);
    const said = await erase("check", { erasing: "off" });
    expect([said.code, /old_hashes=(\d+)/.exec(said.lines[0])[1], said.lines.at(-1)]).toEqual([old, String(old), old ? "result=late" : "result=ok"]);
  }
});

