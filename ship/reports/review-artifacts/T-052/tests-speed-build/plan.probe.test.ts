import { Client } from "pg";
import { describe, it, vi } from "vitest";

import { inForce } from "../../src/staff/read.js";
import { readFixtures } from "../../src/staff/test-read-fixtures.js";
import { skipDbTests } from "../../src/test-db.js";

type Node = Record<string, unknown> & { Plans?: Node[] };

describe.skipIf(skipDbTests)("probe: the plan of the last page", () => {
  const t = readFixtures();
  const staff = { staff: "s1" };

  it("prints the plan", { timeout: 600_000 }, async () => {
    const loader = new Client({ connectionString: t.url });
    await loader.connect();
    let at = Date.now();
    await loader.query("BEGIN");
    await loader.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status, line_id)
      SELECT 'acct_load_' || n, 'load_' || lpad(n::text, 5, '0'), '2026-12-16', true,
        CASE WHEN n <= 800 THEN 'banned' ELSE 'active' END, gen_random_uuid() FROM generate_series(1, 5000) n`);
    await loader.query(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
      SELECT 'rpt_load_' || n, 'acct_load_' || (n + 800), 'acct_load_' || (n % 800 + 1), 'profile', 'other', now(),
        now() + interval '30 days' FROM generate_series(1, 4000) n`);
    await loader.query(`INSERT INTO blocks SELECT 'acct_load_' || n, 'acct_load_' || m
      FROM generate_series(801, 5000) n, generate_series(1, 14) m`);
    await loader.query("COMMIT");
    await loader.query("ANALYZE accounts, reports, blocks");
    console.log("load ms", Date.now() - at);

    const spy = vi.spyOn(Client.prototype, "query");
    at = Date.now();
    await inForce(t.pool, staff, 79);
    console.log("inForce ms", Date.now() - at);
    const sent = (spy.mock.calls as unknown[][]).map(([query, values]) => typeof query === "string"
      ? { text: query, values: values as unknown[] | undefined } : query as { text: string; values?: unknown[] });
    spy.mockRestore();
    for (const statement of sent.filter((q) => /\b(reports|blocks)\b/.test(q.text ?? ""))) {
      const { rows } = await loader.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${statement.text}`, statement.values);
      const root = (rows[0]["QUERY PLAN"] as { Plan: Node }[])[0]!.Plan;
      console.log("root buffers hit", root["Shared Hit Blocks"], "read", root["Shared Read Blocks"]);
      const walk = (node: Node, depth: number) => {
        console.log(" ".repeat(depth), node["Node Type"], node["Relation Name"] ?? "", node["Index Name"] ?? "",
          "rows", node["Actual Rows"], "loops", node["Actual Loops"], "removed", node["Rows Removed by Filter"] ?? 0,
          node["Rows Removed by Join Filter"] ?? 0, node["Subplan Name"] ?? "");
        for (const child of node.Plans ?? []) walk(child, depth + 1);
      };
      walk(root, 0);
    }
    await loader.end();
  });
});
