// Vitest config of this review. PROBE=<file> replaces the body of src/t1-ended-pair.test.ts, REV=<commit> loads the eight
// production modules of that commit, FAULT=<name> plants one fault. Every replacement says LOADED on stderr.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const { FAULT = "", PROBE = "", REV = "" } = process.env;
const modules = new Set(["friends.ts", "calls/routes.ts", "consent/confirmation.ts", "consent/facts.ts", "consent/off.ts",
  "consent/ordering.ts", "consent/routes.ts", "consent/v3.ts"]);

// name: [module, before, after]
const faults = {
  // The first look without a key is left out: is withoutWait, with its new filter, still able to see a wait?
  noFirstLook: ["friends.ts", "  const initial = await checkedFriendship(db, id, me);\n  await lockPairKeys",
    '  const initial = (await one<FriendRow>(db, "SELECT * FROM friendships WHERE id = $1", [id]))!;\n  await lockPairKeys'],
  // The same for the exclusive key of the legacy PUT.
  noFirstLookOff: ["consent/off.ts", "  const friendship = await checkedFriendship(db, friendshipId, me);\n  await lockPairKeys",
    '  const friendship = (await db.query<FriendRow>("SELECT * FROM friendships WHERE id = $1", [friendshipId])).rows[0]!;\n  await lockPairKeys'],
  // The check under the key is left out: consentRow is then reached for an ended pair and gives the 500.
  noSecondLook: ["friends.ts", '"shared");\n  return checkedFriendship(db, id, me);\n}', '"shared");\n  return initial;\n}'],
  // The look after the media probe is left out.
  noLookAfterProbe: ["calls/routes.ts", "      const initial = await checkedFriendship(db, friendshipId, me);\n      const pair",
    '      const initial = (await one<FriendRow>(db, "SELECT * FROM friendships WHERE id = $1", [friendshipId]))!;\n      const pair'],
  // A call that is still there, but terminal, also gets 404 from lockCall.
  terminalKept404: ["calls/routes.ts", 'if (!live || (viewerId && !await one(db, "SELECT 1 FROM calls WHERE id = $1", [id]))) {', "if (!live || viewerId) {"],
  // confirmOrdered alone is quiet again.
  confirmQuiet: ["consent/v3.ts", "    WHERE friendship_id = $1 AND account_id = $2 FOR UPDATE\n  `, [id, me]));",
    '    WHERE friendship_id = $1 AND account_id = $2 FOR UPDATE\n  `, [id, me]).then((row) => { if (!row) throw new HttpError(404, "not_found"); return row; }));'],
  // An OFF also needs the notice row.
  offNeedsNotice: ["consent/routes.ts", "      if (state.mutual && !wasEnabled) {",
    '      if (!body.enabled) consentRow(await one(db, "SELECT 1 FROM pair_notice WHERE friendship_id = $1", [id]));\n      if (state.mutual && !wasEnabled) {'],
};

export default {
  test: { testTimeout: 90_000, hookTimeout: 60_000 },
  plugins: [{
    name: "t052-t1r2-review", enforce: "pre",
    transform(source, id) {
      const module = id.split("/services/backend/src/")[1];
      // TARGET is the test file whose body is replaced, so that two lanes never run one file twice at once.
      if (PROBE && module === (process.env.TARGET ?? "t1-ended-pair.test.ts")) {
        process.stderr.write(`LOADED PROBE ${PROBE}\n`);
        return readFileSync(PROBE, "utf8");
      }
      let text = source;
      if (REV && modules.has(module)) {
        text = execFileSync("git", ["show", `${REV}:projects/yaarian/services/backend/src/${module}`], { encoding: "utf8" });
        process.stderr.write(`LOADED REV ${REV.slice(0, 8)} ${module}\n`);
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
