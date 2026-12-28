// Opus review of T-052 T2: faults are planted in memory (nothing in the source tree changes); LOADED proves each one.
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const yaarian = `${here}../../projects/yaarian`;
const backend = `${yaarian}/services/backend`;
const fault = process.env.O_FAULT ?? "none";

const ENDED = "/safety/erase/ended.ts";
// name -> [file suffix, text on the head, planted text]
const FAULTS = {
  // The rule says "known" to everything: what the base answers.
  base: [ENDED, "return `(${call}.kind <> 'friend' OR", "return `(true OR ${call}.kind <> 'friend' OR"],
  // A suspension or ban of the other person no longer counts.
  "for-good-only": [ENDED, '(SELECT ${endedAtSql("f", other)} AS at', '(SELECT CASE WHEN ${other} IS NOT NULL THEN ${endedForGoodAtSql("f")} END AS at'],
  // Only friendships.removed_at.
  "removed-only": [ENDED, '(SELECT ${endedAtSql("f", other)} AS at', "(SELECT CASE WHEN ${other} IS NOT NULL THEN f.removed_at END AS at"],
  // The viewer takes the place of the other.
  "viewer-is-other": [ENDED, "THEN ${call}.callee ELSE ${call}.caller END`", "THEN ${call}.caller ELSE ${call}.callee END`"],
  // The caller is always "the other".
  "caller-is-other": [ENDED, "THEN ${call}.callee ELSE ${call}.caller END`", "THEN ${call}.caller ELSE ${call}.caller END`"],
  // Any friendship of the two people, not the call's own.
  "any-friendship": [ENDED, "WHERE f.id = ${call}.friendship_id) ended",
    "WHERE f.account_a IN (${call}.caller, ${call}.callee) AND f.account_b IN (${call}.caller, ${call}.callee)) ended"],
  // No line row: everything is known.
  "no-line-known": [ENDED, "ended.at >= ${eraseLineSql}))`", "ended.at >= COALESCE(${eraseLineSql}, '-infinity'::timestamptz)))`"],
  // The strict comparison.
  strict: [ENDED, "ended.at >= ${eraseLineSql}))`", "ended.at > ${eraseLineSql}))`"],
  // The clock in place of the line.
  clock: [ENDED, "ended.at >= ${eraseLineSql}))`", "ended.at >= clock_timestamp() - interval '48 hours'))`"],
  // An open-to-talk call is treated as a friend call.
  "open-counts": [ENDED, "${call}.kind <> 'friend' OR", "${call}.kind = 'practice' OR"],
  // The read door says nothing.
  "read-off": ["/calls/routes.ts", "if (!row || !row.known || (requester", "if (!row || (requester"],
  // The action door looks only at calls that are over.
  "action-terminal-only": ["/calls/terminal.ts", "if (!call || !call.known ||", "if (!call || (TERMINAL.has(call.state) && !call.known) ||"],
  // The action door looks only at live calls.
  "action-live-only": ["/calls/terminal.ts", "if (!call || !call.known ||", "if (!call || (!TERMINAL.has(call.state) && !call.known) ||"],
  // The token door looks after the refusal of an ended call.
  "token-late": ["/rooms/mint-precheck.ts", '  if (!call.known) throw new HttpError(404, "not_found");\n', ""],
  // The token door looks after the way out for a call past its time.
  "token-after-due": ["/rooms/mint-precheck.ts", '  if (!call.known) throw new HttpError(404, "not_found");\n', ""],
  // The base's guards for a row that is gone.
  "no-1001": ["/calls/routes.ts", 'if (!result) throw new HttpError(404, "not_found");', 'if (!result) throw new Error("gone");'],
  "lockcall-gone-loud": ["/calls/routes.ts", 'WHERE id = $1", [id]))) {\n      throw new HttpError(404, "not_found");', 'WHERE id = $1", [id]))) {\n      throw new Error("gone");'],
};
const SECOND = {
  "token-late": ["  refuseEndedCall(call);\n", '  refuseEndedCall(call);\n  if (!call.known) throw new HttpError(404, "not_found");\n'],
  "token-after-due": ["  if (due) return { snapshot, due };\n", '  if (due) return { snapshot, due };\n  if (!call.known) throw new HttpError(404, "not_found");\n'],
};
const swap = (source, from, to) => {
  if (source.split(from).length !== 2) throw new Error(`source drift for ${fault}`);
  return source.replace(from, () => to);
};
if (fault !== "none" && !FAULTS[fault]) throw new Error(`no such fault: ${fault}`);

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
    name: "opus-t2-faults",
    enforce: "pre",
    transform(source, id) {
      const planted = FAULTS[fault];
      if (!planted || !id.endsWith(planted[0])) return undefined;
      let changed = swap(source, planted[1], planted[2]);
      if (SECOND[fault]) changed = swap(changed, ...SECOND[fault]);
      process.stderr.write(`LOADED ${fault}: ${planted[0]}\n`);
      return changed;
    },
  }],
};
