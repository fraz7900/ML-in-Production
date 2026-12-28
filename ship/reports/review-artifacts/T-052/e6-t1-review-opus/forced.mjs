// Config for F-T-051-790: every settings write of the stamp test is held, so its COMMIT comes while the rise is prepared.
// OLD=1 loads the test as it was before 8db07ae8. SECOND=1 plants a second read after the authorizer's own.
import { execFileSync } from "node:child_process";

const { OLD = "", SECOND = "" } = process.env;
const swap = (text, before, after) => {
  if (text.split(before).length !== 2) throw Error(`found ${text.split(before).length - 1} times: ${before}`);
  return text.replace(before, () => after);
};
export default {
  test: { testTimeout: 60_000, hookTimeout: 30_000 },
  plugins: [{
    name: "f-t-051-790", enforce: "pre",
    transform(source, id) {
      if (id.endsWith("/src/consent-legacy-rise-stamps.test.ts")) {
        const text = OLD ? execFileSync("git", ["show", "8db07ae8~1:projects/yaarian/services/backend/src/consent-legacy-rise-stamps.test.ts"],
          { encoding: "utf8" }) : source;
        const at = text.indexOf('it("legacy rise authorizer reads both toggles');
        process.stderr.write(`LOADED FORCED ${OLD ? "old" : "new"} test\n`);
        return text.slice(0, at) + swap(swap(text.slice(at),
          "      return (originalQuery as (...args: unknown[]) => unknown).apply(this, queryArgs) as never;",
          `      if (text.includes("write_stamp") && dispatcherClients.has(this)) await new Promise((r) => setTimeout(r, 150));
      if (/UPDATE accounts/.test(text) && /quiet_hours/.test(text)) { process.stderr.write("LOADED HOLD\\n"); await new Promise((r) => setTimeout(r, 500)); }
      return (originalQuery as (...args: unknown[]) => unknown).apply(this, queryArgs) as never;`),
        "      expect(sqlSeen).toHaveLength(1);",
        '      console.log("PROBE: seen", JSON.stringify(sqlSeen.map((sql) => sql.replace(/\\s+/g, " ").slice(0, 60)))); expect(sqlSeen).toHaveLength(1);');
      }
      if (SECOND && id.endsWith("/src/consent/notice.ts")) {
        process.stderr.write("LOADED FAULT second read\n");
        return swap(source, "    if (protocol !== EVENT_PROTOCOL_V2) return true;",
          "    if (!sameStamps((await readNotice(fresh, row.id))!, stamps)) return false;\n    if (protocol !== EVENT_PROTOCOL_V2) return true;");
      }
    },
  }],
};
