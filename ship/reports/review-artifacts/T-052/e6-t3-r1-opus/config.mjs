import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const yaarian = `${here}../../projects/yaarian`;
const backend = `${yaarian}/services/backend`;
const fault = process.env.O_FAULT ?? "none";

// name -> [file suffix, text on the head, planted text]
const FAULTS = {
  // The deletion that is only noticed at the row lock is no longer classified.
  "lock-miss": ["/rooms/join-check.ts", "    if (!call.rowCount) return reclassifyMissingCall(db, locked);\n", ""],
  // The base's behaviour when the call goes between the first read and the decision.
  "parties-miss": ["/rooms/join-check.ts", "if (!parties) return reclassifyMissingCall(db, locked);", "if (!parties) throw new JoinCheckError();"],
  // The reply to DeleteRoom counts as proof; no probe after it.
  "no-final-probe": ["/rooms/join-check.ts", "    return await probeRoom(services, name) === null;\n  }).catch(() => false);", "    return true;\n  }).catch(() => false);"],
  // A failed probe reads as absence.
  "error-is-absent": ["/rooms/join-check.ts", "=== null;\n  }).catch(() => false);", "=== null;\n  }).catch(() => true);"],
  // LiveKit is asked while the inbox row is locked.
  "rpc-under-lock": ["/rooms/join-check.ts", 'if (row.kind === "room_started") return { outcome: "close_erased", roomName: row.room_name };',
    'if (row.kind === "room_started") { throw new Error("placeholder"); }'],
  // An erased call's join is ignored after all.
  "join-ignored": ["/rooms/join-check.ts", '  await markRemoval(db, row);\n  return { outcome: "denied", target: targetOf(row) };\n}\n\nasync function reclassify',
    '  await completeRow(db, row.event_id);\n  return { outcome: "ignored" };\n}\n\nasync function reclassify'],
  // A failed close never backs off and never counts.
  "no-postpone": ["/rooms/join-check.ts", "absent ? completeRow(db, eventId) : postpone(db, services, eventId)", "absent ? completeRow(db, eventId) : Promise.resolve()"],
  // The close is bound to the SID of the event instead of the reserved name.
  "bound-sid": ["/rooms/join-check.ts", "await services.media.close(name, []).catch(() => undefined);", 'await services.media.close(name, [], "RM_of_the_event").catch(() => undefined);'],
  // The sweep touches a name that occurs twice.
  "sweep-twice": ["/rooms/sweep.ts", "owned.has(room.name) && counts.get(room.name) === 1", "owned.has(room.name)"],
  // The new catch in removalAlreadyPending is taken out.
  "swept-404": ["/rooms/join-check.ts", 'if (!(error instanceof HttpError && error.status === 404 && error.code === "not_found")) throw error;', "throw error;"],
  // The denied join of an erased call is not stored as a removal.
  "no-mark": ["/rooms/join-check.ts", '  await markRemoval(db, row);\n  return { outcome: "denied", target: targetOf(row) };', '  return { outcome: "denied", target: targetOf(row) };'],
  // Queue order of the base commit.
  "base-order": ["/rooms/join-check.ts", "ORDER BY CASE WHEN work = 'remove' AND place < 10 THEN 0 WHEN work = 'check' AND place = 1 THEN 1 ELSE 2 END,\n    retry_at LIMIT 10", "ORDER BY retry_at LIMIT 10"],
  // The reserved check runs before the removals.
  "check-first": ["/rooms/join-check.ts", "WHEN work = 'remove' AND place < 10 THEN 0 WHEN work = 'check' AND place = 1 THEN 1 ELSE 2 END", "WHEN work = 'check' AND place = 1 THEN 0 WHEN work = 'remove' AND place < 10 THEN 1 ELSE 2 END"],
  // The deadline after COMMIT is no longer observed (for the fixture of test 1305).
  "late-commit": ["/rooms/join-phases.ts", "    if ((replyAt ?? clock.now()) >= bound) throw new JoinCheckError();\n", ""],
};
// The close under the inbox lock: the real function, called inside the transaction.
FAULTS["rpc-under-lock"][2] = `if (row.kind === "room_started") {
    await heldServices!.media.close(row.room_name, []).catch(() => undefined);
    return { outcome: "close_erased", roomName: row.room_name };
  }`;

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
    name: "opus-t3-faults",
    enforce: "pre",
    transform(source, id) {
      const planted = FAULTS[fault];
      if (!planted || !id.endsWith(planted[0])) return undefined;
      if (source.split(planted[1]).length !== 2) throw new Error(`source drift for ${fault}`);
      let changed = source.replace(planted[1], () => planted[2]);
      if (fault === "rpc-under-lock") {
        changed = changed.replace("async function decideErasedCall(", "let heldServices: Services | undefined;\nasync function decideErasedCall(")
          .replace("  const { pool } = services;\n  // The first reads", "  heldServices = services;\n  const { pool } = services;\n  // The first reads");
      }
      process.stderr.write(`LOADED ${fault}: ${planted[0]}\n`);
      return changed;
    },
  }],
};
