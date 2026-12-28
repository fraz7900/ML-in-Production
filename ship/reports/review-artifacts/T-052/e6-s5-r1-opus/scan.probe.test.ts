import { readdirSync, readFileSync } from "node:fs";

import { expect, it } from "vitest";

import { s0Violations, scanSource } from "@src/lock-sites.js";

const SRC = new URL("../../projects/yaarian/services/backend/src/", import.meta.url);
const sources = () => {
  const found = new Map<string, string>();
  for (const entry of readdirSync(SRC, { recursive: true, encoding: "utf8" })) {
    if (!entry.endsWith(".ts") || /\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry)) continue;
    found.set(entry, readFileSync(new URL(entry, SRC), "utf8"));
  }
  return found;
};
const swap = (file: string, from: string, to: string) => {
  const all = sources();
  const text = all.get(file)!;
  if (!text.includes(from)) throw new Error(`no such text in ${file}: ${from}`);
  return all.set(file, text.replace(from, to));
};
const plant = (file: string, text: string) => sources().set(file, text);
const TAKE = "if (!await lockErasePair(db, friendshipId)) return result(\"nothing_left\");";
const route = (body: string) => `import { lockErasePair, lockPairKeys } from "../db.js";
export function register(app, pool) {
  app.post("/v1/planted", async (request) => {
    await transact(pool, async (db) => {
${body}
    });
  });
}
`;
const cases: Record<string, () => Map<string, string>> = {
  "nothing planted": sources,
  "control: an exclusive two-int key written out in the step": () => swap("safety/erase/call-step.ts", TAKE, `${TAKE}\nawait db.query("SELECT pg_advisory_xact_lock($1, $2)", [1, 2]);`),
  "control: a session lock in the step": () => swap("safety/erase/call-step.ts", TAKE, `${TAKE}\nawait db.query("SELECT pg_advisory_lock(7)");`),
  "a user's route takes the erase key": () => plant("friends/planted.ts", route("      await lockErasePair(db, request.body.id);")),
  "a user's route takes it after a call row lock": () => plant("friends/planted.ts", route("      await db.query(\"SELECT 1 FROM friendships WHERE id = $1 FOR UPDATE\", [request.body.id]);\n      await lockErasePair(db, request.body.id);")),
  "after the pair keys": () => plant("friends/planted.ts", route("      await lockPairKeys(db, [a, b], \"shared\");\n      await lockErasePair(db, request.body.id);")),
  "before the pair keys": () => plant("friends/planted.ts", route("      await lockErasePair(db, request.body.id);\n      await lockPairKeys(db, [a, b], \"shared\");")),
  "under another name": () => plant("friends/planted.ts", route("      const take = lockErasePair;\n      await take(db, request.body.id);")),
  "the step takes its key after the rows": () => swap("safety/erase/call-step.ts", TAKE, `await db.query("SELECT 1 FROM calls WHERE friendship_id = $1 FOR UPDATE", [friendshipId]);\n${TAKE}`),
  "the step takes no key": () => swap("safety/erase/call-step.ts", TAKE, ""),
  "the key helper takes it shared": () => swap("db.ts", "pg_advisory_xact_lock(LEAST(", "pg_advisory_xact_lock_shared(LEAST("),
  "the key helper takes (hi, lo)": () => swap("db.ts", "LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq)", "GREATEST(a.lock_seq, b.lock_seq), LEAST(a.lock_seq, b.lock_seq)"),
  "beside the call key": () => plant("friends/planted.ts", route("      await lockErasePair(db, request.body.id);\n      await lockCallKey(db, [a, b], \"exclusive\");")),
  "in the call read, that may take no key": () => swap("calls/routes.ts", "app.get(\"/v1/calls/:id\"", "app.get(\"/v1/calls/:id\""),
  "in talk/, after the talk keys": () => plant("talk/planted.ts", route("      await lockPairKeys(db, [a, b], \"shared\");\n      await lockTalkKeys(db, a, b);\n      await lockErasePair(db, request.body.id);")),
  "control: in talk/, pair keys after the talk keys": () => plant("talk/planted.ts", route("      await lockPairKeys(db, [a, b], \"shared\");\n      await lockTalkKeys(db, a, b);\n      await lockPairKeys(db, [a, b], \"shared\");")),
  "in the report route, before its keys": () => swap("safety/routes.ts", "await lockPairKeys(db, [me, target], \"shared\");", "await lockErasePair(db, \"x\"); await lockPairKeys(db, [me, target], \"shared\");"),
  "in lockCall, after the call row": () => swap("calls/routes.ts", "await lockPairKeys(db, [initial.caller, initial.callee], \"shared\");", "await lockPairKeys(db, [initial.caller, initial.callee], \"shared\"); await lockErasePair(db, \"x\");"),
  "in the consent switch, before its keys": () => swap("consent/off.ts", "await lockPairKeys(", "await lockErasePair(db, \"x\");\n  await lockPairKeys("),
};
it("scan", () => {
  for (const [name, make] of Object.entries(cases)) {
    let said: string;
    try { said = JSON.stringify(s0Violations(make()).map(({ rule, file }) => `${file}: ${rule}`.slice(0, 150))); }
    catch (error) { said = `NOT PLANTED ${String(error)}`; }
    let kinds = "";
    try { kinds = scanSource("safety/erase/call-step.ts", make().get("safety/erase/call-step.ts")!).map(({ kind }) => kind).join(); } catch { /* not planted */ }
    // The smallest guard proposed in F-T-052-1361.
    let guard = "";
    try {
      const all = make();
      const elsewhere = [...all].filter(([file, text]) => file !== "db.ts" && file !== "safety/erase/call-step.ts" && /\blockErasePair\b/.test(text)).map(([file]) => file);
      const helper = all.get("db.ts")!.includes("SELECT pg_advisory_xact_lock(LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq))");
      guard = elsewhere.length || !helper ? `GUARD RED ${elsewhere.join() || "helper"}` : "GUARD green";
    } catch { /* not planted */ }
    console.log(`SCAN ${name} => ${guard} ${said} INVENTORY ${kinds === "helper-call,row-lock" ? "green" : `RED ${kinds}`}`);
  }
  expect(true).toBe(true);
}, 100_000);
