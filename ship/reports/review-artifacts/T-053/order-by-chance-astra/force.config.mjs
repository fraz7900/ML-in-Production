import { execFileSync } from "node:child_process";
const revision = process.env.REVIEW_REV;
const step = Number(process.env.REVIEW_STEP);
if (![0, 1000, 2000].includes(step)) throw Error("step");
const paths = ["staff/truth.test.ts", "bio-opener.test.ts", "safety/erase/f7-story.test.ts"];
export default {
  test: { testTimeout: 15000, hookTimeout: 15000 },
  plugins: [{
    name: "review-fixtures", enforce: "pre",
    transform(_code, id) {
      const file = paths.find(p => id.endsWith("/services/backend/src/" + p));
      if (!file) return;
      // Only these three files differ between the trees. Feed Vitest the exact Git blob, in memory.
      const original = execFileSync("git", ["show", revision + ":projects/yaarian/services/backend/src/" + file], { encoding: "utf8" });
      const chat = file === paths[2];
      const table = chat ? "messages" : "reports";
      const column = chat ? "sent_at" : "created_at";
      // The trigger takes an independent origin before either INSERT, unaffected by any test UPDATE.
      const setup = `
        await suite.pool.query(\`
          CREATE TABLE review_clock (origin timestamptz, writes int);
          INSERT INTO review_clock VALUES (date_trunc('milliseconds', clock_timestamp()),0);
          CREATE FUNCTION review_stamp() RETURNS trigger LANGUAGE plpgsql AS $$
          DECLARE stamp timestamptz;
          BEGIN
            UPDATE review_clock SET writes = writes + 1
              RETURNING origin - (writes-1) * interval '${step} milliseconds' INTO stamp;
            ${chat ? "" : "NEW.retain_until := stamp + (NEW.retain_until - NEW.created_at);"}
            NEW.${column} := stamp;
            RETURN NEW;
          END $$;
          CREATE TRIGGER review_stamp BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION review_stamp();
        \`);`;
      // For ties the staff helper takes the lower id as newest, the other two sort it first.
      const ids = `${chat ? 'import { vi } from "vitest";' : ""}
        vi.mock("@yaarian/shared", async importOriginal => {
          const original = await importOriginal();
          let n = 5000;
          return { ...original, newOpaqueId(prefix) {
            if (prefix !== "${chat ? "msg" : "rpt"}") return original.newOpaqueId(prefix);
            n += ${file === paths[0] || (file === paths[1] && process.env.REVIEW_ASCENDING === "1") ? 1 : -1};
            return prefix + "_" + String(n).padStart(24, "0");
          }};
        });`;
      const marker = "suite = await isolatedDatabase();";
      if (original.split(marker).length !== 2) throw Error(file);
      console.log("forcing", revision, file, step, "ms back per INSERT", "bio ascending", process.env.REVIEW_ASCENDING === "1");
      return ids + "\n" + original.replace(marker, () => marker + setup);
    }
  }]
};
