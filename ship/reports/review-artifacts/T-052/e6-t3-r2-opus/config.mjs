import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const yaarian = `${here}../../projects/yaarian`;
const backend = `${yaarian}/services/backend`;
const fault = process.env.O_FAULT ?? "";
const JC = "/rooms/join-check.ts";

// Whole older sources, read from my scratch: name -> { file suffix: scratch file }
const OLD = {
  "at-9cfd47da": { [JC]: "join-check.9cfd47da.txt" },
  "at-base": { [JC]: "join-check.09bc5e81.txt", "/rooms/sweep.ts": "sweep.09bc5e81.txt" },
};

// name -> [file suffix, text on the head, planted text]
const FAULTS = {
  // Comparison only: the head with the base's queue order.
  "base-order": [JC, "ORDER BY CASE WHEN work = 'check' AND place = 1 THEN 0 WHEN work = 'remove' AND place <= 7 THEN 1\n    WHEN work = 'check' AND place <= 3 THEN 2 ELSE 3 END, kind = 'room_started', retry_at LIMIT 10", "ORDER BY retry_at LIMIT 10"],
  // One closing per join event, not one per room SID.
  "close-per-join": [JC, '.update(row.room_sid).digest("hex")', '.update(row.event_id).digest("hex")'],
  // Nine places for removals, as before the repair.
  "nine-removals": [JC, "work = 'remove' AND place <= 7", "work = 'remove' AND place <= 9"],
  // Two reserved checks in place of three.
  "two-checks": [JC, "work = 'check' AND place <= 3", "work = 'check' AND place <= 2"],
  // The swept removal of an erased call is ended in place of kept.
  "swept-ended": [JC, "throw error;\n    return false;", "throw error;\n    return true;"],
  // Any error of the call lock counts as "erased".
  "wide-catch": [JC, 'if (!(error instanceof HttpError && error.status === 404 && error.code === "not_found")) throw error;\n    return false;', "void error; void HttpError;\n    return false;"],
  // The closing carries the join's name but is stored already done-by: due only in an hour.
  "close-later": [JC, "(event_id, kind, event_created_at, room_name, room_sid)\n    VALUES ($1, 'room_started', floor(extract(epoch FROM clock_timestamp())), $2, $3)",
    "(event_id, kind, event_created_at, room_name, room_sid, retry_at)\n    VALUES ($1, 'room_started', floor(extract(epoch FROM clock_timestamp())), $2, $3, clock_timestamp() + interval '1 hour')"],
  // The closing is stored for every refused join, also that of a live call.
  "close-live": [JC, "  await markRemoval(db, row);\n  return call.kind", "  await queueErasedRoomClose(db, row);\n  await markRemoval(db, row);\n  return call.kind"],
  // The closing is stored on another connection, so it stays when the refusal is rolled back.
  "close-outside": [JC, "    if (!snapshot) return decideErasedCall(db, locked);", "    if (!snapshot) { if (locked.kind !== \"room_started\") await queueErasedRoomClose(pool, locked); return decideErasedCall(db, locked); }"],
};

export default {
  root: backend,
  resolve: { alias: [
    { find: /^vitest$/, replacement: `${yaarian}/node_modules/vitest/dist/index.js` },
    { find: /^@yaarian\/shared$/, replacement: `${yaarian}/packages/shared/src/index.ts` },
    { find: /^@src\//, replacement: `${backend}/src/` },
  ] },
  server: { fs: { strict: false } },
  test: {
    include: ["src/**/*.test.ts", `${here}*.probe.ts`],
    testTimeout: 120_000, hookTimeout: 120_000, maxWorkers: 1,
  },
  plugins: [{
    name: "opus-t3r2-faults",
    enforce: "pre",
    transform(source, id) {
      if (fault && !FAULTS[fault] && !OLD[fault]) throw new Error(`unknown fault ${fault}`);
      const old = Object.entries(OLD[fault] ?? {}).find(([suffix]) => id.endsWith(suffix));
      if (old) {
        process.stderr.write(`LOADED ${fault}: ${old[0]}\n`);
        return readFileSync(`${here}${old[1]}`, "utf8");
      }
      const planted = FAULTS[fault];
      if (!planted || !id.endsWith(planted[0])) return undefined;
      if (source.split(planted[1]).length !== 2) throw new Error(`source drift for ${fault}`);
      process.stderr.write(`LOADED ${fault}: ${planted[0]}\n`);
      return source.replace(planted[1], () => planted[2]);
    },
  }],
};
