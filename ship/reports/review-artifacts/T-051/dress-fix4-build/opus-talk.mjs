// In memory only. FAULT = one planted product fault in src/talk (or none); FILE = old: the talk test files as at fcb7337f.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { FAULT = "none", FILE = "new" } = process.env;
const here = fileURLToPath(new URL(".", import.meta.url));
const ran = (name) => `process.stderr.write("fault_ran=${name}\\n");`;
const ROW = `  const row = await one<TalkRow>(db, "SELECT * FROM talk_requests WHERE id = $1 FOR UPDATE", [id]);`;
const FAULTS = {
  // A yes takes no account or pair key at all.
  accept_no_keys: ["accept.ts", `  await lockPairKeys(db, [requester, me], "shared");`, `  ${ran("accept_no_keys")}`],
  // A create takes no account or pair key at all.
  ask_no_pair_key: ["routes.ts", `  await lockPairKeys(db, [ask.me, ask.to], "shared");`, `  ${ran("ask_no_pair_key")}`],
  // 760: a create first waits 150 ms for a key of its own, a short wait of another kind that ends by itself.
  short_wait: ["routes.ts", `    (db, deliver) => askWithinKeys(db, deliver, ask, services), Math`, `    async (db, deliver) => {
      const other = await services.pool.connect();
      await other.query("BEGIN");
      await other.query("SELECT pg_advisory_xact_lock(4242, hashtext($1))", [ask.idempotencyKey]);
      setTimeout(() => { void other.query("ROLLBACK").finally(() => other.release()); }, 150);
      ${ran("short_wait")}
      await db.query("SELECT pg_advisory_xact_lock(4242, hashtext($1))", [ask.idempotencyKey]);
      return askWithinKeys(db, deliver, ask, services);
    }, Math`],
  // A create takes no talk key, so a second one gets through.
  ask_no_talk_keys: ["routes.ts", `  await lockTalkKeys(db, ask.me, ask.to);`, `  ${ran("ask_no_talk_keys")}`],
  // "Not now" and cancel take the row before the keys.
  end_row_first: ["end.ts", `  await lockPairKeys(db, [two.requester, two.recipient], "shared");\n${ROW}`,
    `  ${ran("end_row_first")}\n${ROW}\n  await lockPairKeys(db, [two.requester, two.recipient], "shared");`],
};
const TESTS = ["accept-beside", "block-closing", "end", "routes"];

export default {
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "dressfix3-o-talk", enforce: "pre",
    transform(source, id) {
      const test = TESTS.find((name) => id.endsWith(`/src/talk/${name}.test.ts`));
      if (test) {
        process.stderr.write(`file_loaded=${test}:${FILE}\n`);
        const text = FILE === "old" ? readFileSync(`${here}old/${test}.test.ts`, "utf8") : source;
        if (!process.env.REPEAT) return text;
        const rows = `it.each(["closing", "block"])("leaves no circle`;
        if (text.split(rows).length !== 2) throw new Error("source drift: random case");
        return text.replace(rows, () => `it.each(Array(${Number(process.env.REPEAT)}).fill("closing"))("leaves no circle`);
      }
      if (FAULT === "none") return;
      const [file, from, to] = FAULTS[FAULT];
      if (!id.endsWith(`/src/talk/${file}`)) return;
      if (source.split(from).length !== 2) throw new Error(`source drift: ${FAULT}`);
      process.stderr.write(`fault_loaded=${FAULT}\n`);
      return source.replace(from, () => to);
    },
  }],
};
