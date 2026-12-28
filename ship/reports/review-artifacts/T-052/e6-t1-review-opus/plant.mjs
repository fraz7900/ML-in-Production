// Vitest config of the review: PROBE=<file> replaces the body of src/t1-ended-pair.test.ts, BASE=1 loads the base modules,
// FAULT=<name> plants one fault. Every replacement says LOADED on stderr.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const { FAULT = "", PROBE = "", BASE = "" } = process.env;
const BASE_ID = "27f2f4440073a7f1bb05e019b8bc930d3cbaa705";
const baseModules = new Set(["friends.ts", "calls/routes.ts", "consent/confirmation.ts", "consent/facts.ts", "consent/off.ts",
  "consent/ordering.ts", "consent/routes.ts", "consent/v3.ts"]);
const FILTER = 'if (!(error instanceof HttpError && error.status === 404 && error.code === "not_found")) throw error;';

// name: [module, before, after]
const faults = {
  keyedNoSecond: ["friends.ts", `"shared");\n  return checkedFriendship(db, id, me);\n}`, `"shared");\n  return initial;\n}`],
  offNoSecond: ["consent/off.ts", "  await lockOffKeys(db, friendshipId, me);\n  return checkedFriendship(db, friendshipId, me);",
    "  const early = await checkedFriendship(db, friendshipId, me);\n  await lockOffKeys(db, friendshipId, me);\n  return early;"],
  own404: ["friends.ts", 'if (mine !== "active") throw new HttpError(401, "unauthorized");', 'if (mine !== "active") throw new HttpError(404, "not_found");'],
  catchGone: ["calls/routes.ts", FILTER, "throw error;"],
  catchAll: ["calls/routes.ts", FILTER, "void error;"],
  liveFirstGone: ["calls/routes.ts", "  if (!initial && live && !viewerId) return undefined;\n", "\n"],
  viewerGone: ["calls/routes.ts", 'if (!live || (viewerId && !await one(db, "SELECT 1 FROM calls WHERE id = $1", [id]))) {', "if (!live) {"],
  nonLiveUndefined: ["calls/routes.ts", 'if (!live || (viewerId && !await one(db, "SELECT 1 FROM calls WHERE id = $1", [id]))) {',
    'if (viewerId && !await one(db, "SELECT 1 FROM calls WHERE id = $1", [id])) {'],
  confirmBang: ["consent/v3.ts", '  `, [id, me]);\n  if (!owner) throw new HttpError(404, "not_found");', "  `, [id, me]);\n  if (!owner) throw new Error(\"planted\");"],
  stranger403: ["friends.ts", "WHERE f.id = $1 AND $2 IN (f.account_a, f.account_b)", "WHERE f.id = $1 AND $2 = $2"],
  waitFirst: ["calls/routes.ts", "      const initial = await checkedFriendship(db, friendshipId, me);\n      const pair",
    '      const initial = (await one<FriendRow>(db, "SELECT * FROM friendships WHERE id = $1", [friendshipId]))!;\n      const pair'],
  createSnapshotGone: ["calls/routes.ts", "      await checkedFriendship(db, friendshipId, me);\n      await decideRing", "\n      await decideRing"],
};

export default {
  test: { testTimeout: 60_000, hookTimeout: 30_000 },
  plugins: [{
    name: "t052-t1-review", enforce: "pre",
    transform(source, id) {
      const module = id.split("/services/backend/src/")[1];
      if (PROBE && module === "t1-ended-pair.test.ts") {
        process.stderr.write(`LOADED PROBE ${PROBE}\n`);
        return readFileSync(PROBE, "utf8");
      }
      let text = source;
      if (process.env.REPEAT && module === "t1-ended-pair.test.ts") {
        // The builder's two call cases, many times, each result kept (a failure is thrown as before).
        const many = `Array.from({ length: ${Number(process.env.REPEAT)} }, (_, n) => n)`;
        const pairs = [['it.each(routes)("%s waits for an open pair', 'it.each(Array<Route>(' + Number(process.env.REPEAT) + ').fill("call create"))("%s waits for an open pair'],
          ['it("accept answers 404 when the call vanishes during the wait"', `it.each(${many})("accept answers 404 when the call vanishes, %s"`]];
        for (const [before, after] of pairs) {
          if (text.split(before).length !== 2) throw Error(`repeat: ${before}`);
          text = text.replace(before, () => after);
        }
        process.stderr.write("LOADED REPEAT\n");
      }
      if (BASE && baseModules.has(module)) {
        text = execFileSync("git", ["show", `${BASE_ID}:projects/yaarian/services/backend/src/${module}`], { encoding: "utf8" });
        process.stderr.write(`LOADED BASE ${module}\n`);
      }
      if (FAULT) {
        if (!faults[FAULT]) throw Error(`no fault ${FAULT}`);
        const [where, before, after] = faults[FAULT];
        if (module === where) {
          if (text.split(before).length !== 2) throw Error(`fault ${FAULT}: text found ${text.split(before).length - 1} times`);
          text = text.replace(before, () => after);
          process.stderr.write(`LOADED FAULT ${FAULT} in ${module}\n`);
        }
      }
      return text === source ? undefined : text;
    },
  }],
};
