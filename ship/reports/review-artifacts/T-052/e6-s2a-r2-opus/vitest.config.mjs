// Fresh Opus (O), T-052 S2a round 2. Faults are planted in memory while a module loads or the migration is read; no tracked file changes.
const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const name = process.env.FAULT ?? "none";
const WHERE = "WHERE call_id = OLD.id AND OLD.caller IN (reporter, target);";
const READ = 'await db.query(await readFile(new URL(file, directory), "utf8"));';

const sql = {
  notPreserved: [WHERE, "WHERE call_id = OLD.id AND OLD.caller IN (reporter, target) AND NOT preserved;"],
  notClosed: [WHERE, "WHERE call_id = OLD.id AND OLD.caller IN (reporter, target) AND closed_at IS NULL;"],
  onlyEmpty: [WHERE, "WHERE call_id = OLD.id AND OLD.caller IN (reporter, target) AND call_caller IS NULL;"],
  oneReport: [WHERE, "WHERE id = (SELECT min(id) FROM reports WHERE call_id = OLD.id) AND OLD.caller IN (reporter, target);"],
  callerIsTarget: [WHERE, "WHERE call_id = OLD.id AND OLD.caller = target;"],
  millis: ["call_at = COALESCE(OLD.accepted_at, OLD.created_at)", "call_at = date_trunc('milliseconds', COALESCE(OLD.accepted_at, OLD.created_at))"],
  answeredByState: ["call_answered = OLD.accepted_at IS NOT NULL", "call_answered = OLD.state = 'accepted'"],
  movesEnd: ["call_caller = OLD.caller\n", "call_caller = OLD.caller, retain_until = retain_until + interval '1 day'\n"],
  allReports: [WHERE, "WHERE (call_id = OLD.id OR call_id IS NOT NULL) AND OLD.caller IN (reporter, target);"],
};
const code = {
  timeFromCopy: ["staff/report.ts", 'CASE WHEN c.id IS NULL THEN call_at ELSE COALESCE(c.accepted_at, c.created_at) END AS "callAt"',
    'COALESCE(call_at, c.accepted_at, c.created_at) AS "callAt"'],
};
if (name !== "none" && !sql[name] && !code[name]) throw new Error(`no fault ${name}`);

const swap = (source, from, to) => {
  if (source.split(from).length !== 2) throw new Error(`fault ${name} does not fit`);
  return source.replace(from, () => to);
};
const inMigration = `
function __fault(file: string, text: string): string {
  if (file !== "043_report_call_facts.sql") return text;
  const parts = text.split(${JSON.stringify(sql[name]?.[0] ?? "")});
  if (parts.length !== 2) throw new Error("fault does not fit the migration");
  process.stderr.write("APPLIED ${name}\\n");
  return parts.join(${JSON.stringify(sql[name]?.[1] ?? "")});
}
`;
const plant = {
  name: "s2ar2o-fault", enforce: "pre",
  transform(source, id) {
    if (sql[name] && id === `${BACKEND}/src/db.ts`) {
      return { code: swap(source, READ, 'await db.query(__fault(file, await readFile(new URL(file, directory), "utf8")));') + inMigration, map: null };
    }
    if (code[name] && id === `${BACKEND}/src/${code[name][0]}`) {
      process.stderr.write(`APPLIED ${name}\n`);
      return { code: swap(source, code[name][1], code[name][2]), map: null };
    }
    return undefined;
  },
};
const packages = {
  name: "s2ar2o-packages", enforce: "pre",
  resolveId(source, importer) {
    if (importer?.startsWith(HERE) && !/^(\.|\/|@src\/|node:)/.test(source)) return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
    return undefined;
  },
};
const probe = process.env.PROBE;
export default {
  root: BACKEND, cacheDir: `${HERE}cache`, plugins: [plant, packages],
  resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
  server: { fs: { strict: false } },
  test: { maxWorkers: probe ? 1 : 2, testTimeout: probe ? 240_000 : 15_000, hookTimeout: probe ? 60_000 : 15_000,
    ...(probe ? { dir: HERE, include: [`${HERE}${probe}.probe.test.ts`] } : {}) },
};
