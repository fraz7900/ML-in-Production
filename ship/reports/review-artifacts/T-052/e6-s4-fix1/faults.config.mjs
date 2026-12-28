import { createHash } from "node:crypto";
import config from "../../projects/yaarian/services/backend/vitest.config.ts";

const variant = process.env.S4_FAULT;
const check = '    if (await one(db, `SELECT 1 FROM friendships f WHERE f.id = $1 AND ${consentEraseWorkSql("f")}`, [friendshipId]))';
const guard = check + " throw new Recheck();";
const replacement = {
  missing: "",
  due: guard.replace('AND ${consentEraseWorkSql("f")}', 'AND ${due} AND ${consentEraseWorkSql("f")}'),
  commit: check + ' return { status: "not_due", deleted: 0 };',
}[variant];
if (replacement === undefined) throw new Error("Select one S4 fault");

export default {
  ...config,
  plugins: [{
    name: "s4-fault",
    enforce: "pre",
    transform(source, id) {
      if (!id.endsWith("/safety/erase/consent-step.ts")) return;
      if (source.split(guard).length !== 2) throw new Error("S4 fault must match exactly once");
      const mutated = source.replace(guard, replacement);
      const hash = createHash("sha256").update(mutated).digest("hex");
      return `console.info("LOADED S4 ${variant} ${hash}");\n${mutated}`;
    },
  }],
};
