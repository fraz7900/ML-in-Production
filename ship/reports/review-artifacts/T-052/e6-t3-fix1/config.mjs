// In-memory planted faults (O_FAULT) and the scratch probes. No source file is changed.
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const yaarian = `${here}../../projects/yaarian`;
const backend = `${yaarian}/services/backend`;
const fault = process.env.O_FAULT ?? "";

// name -> [file suffix, text on the head, planted text]
const FAULTS = {
  // 1134: the catch for an erased call in removalAlreadyPending is taken out.
  "swept-404": ["/rooms/join-check.ts",
    'if (!(error instanceof HttpError && error.status === 404 && error.code === "not_found")) throw error;\n    return false;',
    "throw error;"],
  // 1134: the refused join of an erased call is not stored as a removal.
  "no-mark": ["/rooms/join-check.ts",
    '  await markRemoval(db, row);\n  return { outcome: "denied", target: targetOf(row) };',
    '  return { outcome: "denied", target: targetOf(row) };'],
  // 1134: the sweep touches a name that occurs twice.
  "sweep-twice": ["/rooms/sweep.ts", "owned.has(room.name) && counts.get(room.name) === 1", "owned.has(room.name)"],
  // Older faults whose sweep test changed its setup.
  "sweep-no-refs": ["/rooms/sweep.ts", "\n    UNION SELECT id FROM call_refs WHERE id = ANY($1)", ""],
  "unknown-as-erased": ["/rooms/join-check.ts", "found.state === null && !found.known", "false"],
  // 1132: the look runs without the call lock again.
  "swept-look": ["/rooms/join-check.ts", '    return false;\n  }\n  return otherPendingRemoval', "  }\n  return otherPendingRemoval"],
  // 1131: no closing is stored.
  "no-close": ["/rooms/join-check.ts", "  await queueErasedRoomClose(db, row);\n", ""],
  // 1131: one closing per room name instead of per room SID.
  "close-per-name": ["/rooms/join-check.ts", '.update(row.room_sid).digest("hex")', '.update(row.room_name).digest("hex")'],
  // 1130: due time alone.
  "base-order": ["/rooms/join-check.ts",
    "ORDER BY CASE WHEN work = 'check' AND place = 1 THEN 0 WHEN work = 'remove' AND place <= 7 THEN 1\n    WHEN work = 'check' AND place <= 3 THEN 2 ELSE 3 END, kind = 'room_started', retry_at LIMIT 10",
    "ORDER BY retry_at LIMIT 10"],
  // 1130: every place to removals first.
  "removals-first": ["/rooms/join-check.ts",
    "ORDER BY CASE WHEN work = 'check' AND place = 1 THEN 0 WHEN work = 'remove' AND place <= 7 THEN 1\n    WHEN work = 'check' AND place <= 3 THEN 2 ELSE 3 END",
    "ORDER BY CASE WHEN work = 'remove' THEN 0 ELSE 1 END"],
  // 1130: the oldest check of either kind takes the reserved places.
  "no-kind-place": ["/rooms/join-check.ts", "PARTITION BY work ORDER BY kind = 'room_started', retry_at", "PARTITION BY work ORDER BY retry_at"],
  // 1130: the places that are left go by due time alone.
  "no-kind-rest": ["/rooms/join-check.ts", "ELSE 3 END, kind = 'room_started', retry_at LIMIT 10", "ELSE 3 END, retry_at LIMIT 10"],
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
    testTimeout: 60_000, hookTimeout: 60_000, maxWorkers: 1,
  },
  plugins: [{
    name: "t3-fix-faults",
    enforce: "pre",
    transform(source, id) {
      const planted = FAULTS[fault];
      if (!planted || !id.endsWith(planted[0])) return undefined;
      if (source.split(planted[1]).length !== 2) throw new Error(`source drift for ${fault}`);
      process.stderr.write(`LOADED ${fault}: ${planted[0]}\n`);
      return source.replace(planted[1], () => planted[2]);
    },
  }],
};
