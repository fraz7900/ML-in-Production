// Runs the backend's own tests with one deliberate fault, applied while loading (no file is changed). MUTANT names the fault.
import { fileURLToPath } from "node:url";

const inf = "'infinity'::timestamptz";
const minusInf = "'-infinity'::timestamptz";
const SWEEP = "export async function reconcileAcceptedCalls";
const R = "/src/calls/routes.ts";
const L = "/src/lock-sites.ts";

const swap = (from, to) => (code) => {
  if (code.split(from).length !== 2) throw new Error(`fault text found ${code.split(from).length - 1} times: ${from}`);
  return code.replace(from, () => to);
};
// Applies a fault only before (0) or from (1) the sweep function on.
const inPart = (part, from, to) => (code) => {
  const at = code.indexOf(SWEEP);
  const parts = [code.slice(0, at), code.slice(at)];
  parts[part] = swap(from, to)(parts[part]);
  return parts.join("");
};

const FAULTS = {
  viewWithoutCheck: [R, swap(" && row.planned_end_at instanceof Date) {\n    return TalkCallView", ") {\n    return TalkCallView")],
  readElse: [R, inPart(0, `ELSE ${minusInf}`, `ELSE ${inf}`)],
  readMissing: [R, inPart(0, `COALESCE(c.planned_end_at, ${minusInf})`, `COALESCE(c.planned_end_at, ${inf})`)],
  sweepElse: [R, inPart(1, `ELSE ${minusInf}`, `ELSE ${inf}`)],
  sweepMissing: [R, inPart(1, `COALESCE(planned_end_at, ${minusInf})`, `COALESCE(planned_end_at, ${inf})`)],
  friendEndKind: [R, swap("\"UPDATE calls SET state = 'ended' WHERE id = $1 AND state = $2 RETURNING *\"",
    "\"UPDATE calls SET state = 'ended', end_kind = 'hangup', ended_at = clock_timestamp() WHERE id = $1 AND state = $2 RETURNING *\"")],
  friendSwapped: [R, swap("id: row.id, friendshipId: row.friendship_id, caller: row.caller, callee: row.callee,",
    "id: row.id, friendshipId: row.friendship_id, caller: row.callee, callee: row.caller,")],
  friendRingEnd: [R, swap("ringExpiresAt: row.ring_expires_at.toISOString(),\n    });",
    "ringExpiresAt: new Date(row.ring_expires_at.getTime() + 1).toISOString(),\n    });")],
  scanNoJoin: [L, swap("sql.replace(/\\\\\\r?\\n/g, \"\").replace", "sql.replace")],
  scanNoTab: [L, swap(".replace(/\\\\t/g, \" \")", "")],
  scanNoCr: [L, swap("/\\\\[nr]/g, \"\\n\"", "/\\\\n/g, \"\\n\"")],
  scanNoBracket: [L, swap("rest.slice(0, topLevel(rest).close)", "rest")],
  // Repair proposed in the review: also stop at the next UPDATE calls ... SET.
};

const name = process.env.MUTANT;
if (name && !FAULTS[name]) throw new Error(`unknown fault ${name}`);

export default {
  root: fileURLToPath(new URL("../../projects/yaarian/services/backend/", import.meta.url)),
  cacheDir: fileURLToPath(new URL("./cache", import.meta.url)),
  plugins: [{
    name: "fault",
    enforce: "pre",
    transform(code, id) {
      if (!name || !id.endsWith(FAULTS[name][0])) return null;
      process.stderr.write(`fault applied: ${name}\n`);
      return { code: FAULTS[name][1](code), map: null };
    },
  }],
};
