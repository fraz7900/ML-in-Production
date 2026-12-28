// Faults for the last-page test, planted in memory while loading (--mode clean|cte|count|join). No file is changed.
const PER_PERSON = /SELECT count\(\*\)::int FROM reports r JOIN accounts t ON t\.id = r\.target\s+WHERE t\.id = c\.id OR \(c\.line_id IS NOT NULL AND t\.line_id = c\.line_id\)/;
const OF_EVERYONE = "SELECT count(*)::int FROM reports r JOIN accounts t ON t.id = r.target WHERE t.id = x.id OR (x.line_id IS NOT NULL AND t.line_id = x.line_id)";

export default ({ mode }) => ({
  test: { silent: false, reporters: ["verbose"], testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{ name: "t052-faults", enforce: "pre", transform(code, id) {
    const path = id.split("/services/backend/src/")[1];
    let s = code;
    const swap = (from, to) => {
      const out = s.replace(from, () => to);
      if (out === s) throw new Error(`${path}: no place for ${from}`);
      s = out;
    };
    if (path === "staff/rest.test.ts") {
      swap("expect(rows).toBeGreaterThan(4_000);", 'console.log("ROWS", rows); expect(rows).toBeGreaterThan(4_000);');
    }
    if (path === "staff/read.ts" && mode !== "clean") {
      // The reviewer's fault (count.mjs): the reports gathered once, gone through for each of the 800, before paging.
      if (mode === "cte") {
        swap("WITH barred AS (", "WITH targets AS MATERIALIZED (SELECT t.id,t.line_id FROM reports r JOIN accounts t ON t.id = r.target), barred AS (");
        swap("x.suspended_until, x.status_reason", "x.suspended_until, x.status_reason, (SELECT count(*)::int FROM targets t WHERE COALESCE(t.line_id::text,t.id)=COALESCE(x.line_id::text,x.id)) AS n");
        swap(PER_PERSON, "c.n");
      }
      // The fault the test was made for: each of the 800 counted before paging.
      if (mode === "count") {
        swap("x.suspended_until, x.status_reason", `x.suspended_until, x.status_reason, (${OF_EVERYONE}) AS n`);
        swap(PER_PERSON, "c.n");
      }
      // The same work as one join that no index serves: the rows fall out in a join filter.
      if (mode === "join") {
        swap("tot AS (SELECT count(*)::int AS total FROM barred),", `counted AS (
          SELECT x.id, count(t.id)::int AS n FROM barred x LEFT JOIN (reports r JOIN accounts t ON t.id = r.target)
            ON t.id = x.id OR (x.line_id IS NOT NULL AND t.line_id = x.line_id) GROUP BY x.id),
          tot AS (SELECT count(*)::int AS total FROM barred),`);
        swap(PER_PERSON, "k.n");
        swap("FROM tot LEFT JOIN chosen c ON true", "FROM tot LEFT JOIN chosen c ON true LEFT JOIN counted k ON k.id = c.id");
      }
      console.log("FAULT planted", mode);
    }
    if (s !== code) return { code: s, map: null };
  } }],
});
