// Question 3: the README's steps after a restore, walked with the real command on a database whose line is 30 hours behind
// (a backup of yesterday), then the loop in the mode `all`; and what each mode says about an account with a practice request.
// @ts-nocheck
import { spawnSync } from "node:child_process";
import { createEraseLoop } from "@erase/loop.js";
import { makeKit } from "./kit-switch.ts";

const BACKEND = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/services/backend";
const kit = makeKit();
const url = async () => {
  const [{ s }] = await kit.sql("SELECT current_schema() AS s");
  if (!s.startsWith("suite_")) throw new Error("not my schema");
  return `postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian_t052sw2o_test?options=${encodeURIComponent(`-c search_path=${s}`)}`;
};
async function command(erasing, ...args) {
  const r = spawnSync(process.execPath, ["--import", "tsx", "src/safety/erase/main.ts", ...args], { cwd: BACKEND, encoding: "utf8", timeout: 60_000,
    env: { PATH: process.env.PATH, DEPLOY_ENV: "development", DATABASE_URL: await url(), REDIS_URL: "redis://127.0.0.1:9", ...(erasing && { ERASING: erasing }) } });
  console.log(`$ ERASING=${erasing} erase ${args.join(" ")} -> ${r.status}\n${r.stdout}${r.stderr}`);
  return r;
}
async function minutes(mode, count) {
  const era = Number((await kit.sql("SELECT era FROM consent_era"))[0].era);
  const words = []; let clock = 0;
  const loop = createEraseLoop({ pool: kit.world.pool, mode, consentEra: era, warn: (w) => words.push(w), now: () => clock, pause: async (ms) => { clock += ms; } });
  for (let i = 0; i < count; i++) { await loop.tick(); clock += 60_000; }
  return [...new Set(words)];
}
const left = async () => (await kit.sql(`SELECT (SELECT count(*) FROM friendships)::int AS pairs, (SELECT count(*) FROM calls)::int AS calls,
  (SELECT count(*) FROM friend_requests)::int AS requests, (SELECT count(*) FROM accounts WHERE profile_erased_at IS NOT NULL)::int AS profiles,
  (SELECT count(*) FROM accounts WHERE erased_at IS NOT NULL)::int AS finished`))[0];

it("the restore steps", async () => {
  await kit.pair({ tag: "gone", a: ["closed", 800], b: ["open", 0], consent: true, chatErased: false, calls: [{}] });
  await kit.pair({ tag: "open", consent: true, chatErased: false, calls: [{}] });
  await kit.pair({ tag: "hour", removed: 1, consent: true, chatErased: false, calls: [{}] });
  await kit.request("r1", "open", 100);
  await kit.sql("UPDATE erase_line SET line = clock_timestamp() - interval '78 hours'");
  console.log("off", await minutes("off", 2), await left());
  await kit.sql("ANALYZE");
  await command("off", "check");
  await command("off", "go-on");
  await command("off", "go-on", "--yes");
  await command("off", "check");
  await command("off", "dry-run");
  console.log("all", await minutes("all", 4), await left());
  await command("all", "check");
  expect(await left()).toEqual({ pairs: 2, calls: 2, requests: 0, profiles: 1, finished: 1 });
});

it("an account with a practice request in the mode all", async () => {
  const asker = `acct_${"a".repeat(24)}`, other = `acct_${"b".repeat(24)}`;
  await kit.person(asker, "closed", 800);
  await kit.person(other, "open", 0);
  await kit.sql(`INSERT INTO talk_requests (id, kind, requester, recipient, language, status, prompt_id, idempotency_key, created_at, expires_at, closed_at)
    VALUES ($1, 'practice', $2, $3, 'en', 'expired', 'practice_short', '11111111-1111-4111-8111-111111111111',
      now() - interval '801 hours', now() - interval '801 hours' + interval '4 minutes', now() - interval '800 hours')`,
  [`treq_${"c".repeat(24)}`, asker, other]).catch((e) => console.log("INSERT", e.message));
  console.log("practice", await minutes("all", 3), await left());
  await kit.sql("DELETE FROM talk_requests");
  console.log("after the hourly clean of requests", await minutes("all", 2), await left());
});
