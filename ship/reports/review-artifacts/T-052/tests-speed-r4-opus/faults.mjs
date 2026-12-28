// Opus review of 52e3ef6b. Changes the source while it loads; no tracked file changes. --mode <name>[+old]
const BY = (p, q) => `WHERE t.id = ${p}.id OR (${p}.line_id IS NOT NULL AND t.line_id = ${p}.line_id)`;
const FINAL_COUNT = /SELECT count\(\*\)::int FROM reports r JOIN accounts t ON t\.id = r\.target\s+WHERE t\.id = c\.id OR \(c\.line_id IS NOT NULL AND t\.line_id = c\.line_id\)/;
const BARRED_END = "x.suspended_until, x.status_reason";
const LOADED = `await loader.query("ANALYZE accounts, reports, blocks");`;

const inBarred = (swap, expression, first = "") => {
  if (first) swap("WITH barred AS (", `WITH ${first}, barred AS (`);
  swap(BARRED_END, `${BARRED_END}, ${expression} AS n`);
  swap(FINAL_COUNT, "SELECT c.n");
};
const readFaults = {
  // the fault of the last review, its own text
  astra: (swap) => inBarred(swap, "(SELECT count(*)::int FROM targets t WHERE COALESCE(t.line_id::text,t.id)=COALESCE(x.line_id::text,x.id))",
    "targets AS MATERIALIZED (SELECT t.id,t.line_id FROM reports r JOIN accounts t ON t.id = r.target)"),
  // the same count, only moved up into the list of the barred
  plain: (swap) => inBarred(swap, `(SELECT count(*)::int FROM reports r JOIN accounts t ON t.id = r.target ${BY("x")})`),
  filter: (swap) => inBarred(swap, "(SELECT count(*) FILTER (WHERE r.target = x.id)::int FROM reports r)"),
  // no LIMIT in SQL, the page is cut in the program
  slice: (swap) => {
    swap("SELECT * FROM barred ORDER BY lower(handle), id LIMIT $1 OFFSET $2",
      "SELECT * FROM barred WHERE $1::int > 0 AND $2::int >= 0");
    swap("[PAGE_SIZE, page * PAGE_SIZE, mine])).rows;",
      "[PAGE_SIZE, page * PAGE_SIZE, mine])).rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);");
  },
  // one count for each barred person, sent from the program
  each: (swap) => swap("const total = rows[0]?.total ?? 0;", `
    const everyone = (await db.query("SELECT id, line_id FROM accounts WHERE status IN ('suspended','banned')")).rows;
    const counts = new Map();
    for (const p of everyone) counts.set(p.id, (await db.query("SELECT count(*)::int AS n FROM reports r JOIN accounts t ON t.id = r.target WHERE t.id = $1 OR ($2::uuid IS NOT NULL AND t.line_id = $2)", [p.id, p.line_id])).rows[0].n);
    for (const r of rows) r.reports = counts.get(r.accountId);
    const total = rows[0]?.total ?? 0;`),
  // joined and grouped over all the barred before the page is cut
  group: (swap) => {
    swap("chosen AS (", `counted AS (SELECT b.id, count(r.id)::int AS n FROM barred b LEFT JOIN
      (reports r JOIN accounts t ON t.id = r.target) ON t.id = b.id OR (b.line_id IS NOT NULL AND t.line_id = b.line_id)
      GROUP BY b.id), chosen AS (`);
    swap("SELECT * FROM barred ORDER BY", "SELECT * FROM barred JOIN counted USING (id) ORDER BY");
    swap(FINAL_COUNT, "SELECT c.n");
  },
  // "has a reporter blocked them" worked out for all the barred
  blocked: (swap, source) => {
    const from = source.indexOf("CASE WHEN c.id IS NOT NULL AND NOT (c.id = ANY($3)) THEN (\n          WITH sent");
    const to = source.indexOf(` AS "reporterBlocked"`, from);
    if (from < 0 || to < 0) throw Error("no hit blocked");
    const text = source.slice(from, to);
    swap(text, "c.rb");
    swap(BARRED_END, `${BARRED_END}, ${text.replaceAll("c.", "x.")} AS rb`);
  },
  // work inside one expression: the author's known limit
  array: (swap) => inBarred(swap, "cardinality(array_positions((SELECT ids FROM targets), x.id))",
    "targets AS MATERIALIZED (SELECT array_agg(target) AS ids FROM reports)"),
  // the cheap way for all: one hash, not a real cost
  cheap: (swap) => {
    swap("chosen AS (", "counted AS (SELECT target, count(*)::int AS n FROM reports GROUP BY target), chosen AS (");
    swap("SELECT * FROM barred ORDER BY", "SELECT barred.*, counted.n FROM barred LEFT JOIN counted ON target = barred.id ORDER BY");
    swap(FINAL_COUNT, "SELECT COALESCE(c.n, 0)");
  },
};
// the unchanged query under other plans
const plans = {
  nohash: "SET enable_hashjoin = off", nomerge: "SET enable_mergejoin = off", noloop: "SET enable_nestloop = off",
  noindex: "SET enable_indexscan = off; SET enable_bitmapscan = off; SET enable_indexonlyscan = off", ssd: "SET random_page_cost = 1.1",
  smallmem: "SET work_mem = '64kB'", nomaterial: "SET enable_material = off; SET enable_memoize = off",
};
const codeFaults = {
  tellsCode: ["if (wrote) return { answer: \"unsure\" };", "if (wrote) return { answer: \"unsure\", code: \"x\" } as never;"],
  saysBusy: ["if (wrote) return { answer: \"unsure\" };", ""],
};

export default ({ mode }) => {
  const [name, ...flags] = mode.split("+");
  return {
    test: { silent: false, reporters: ["verbose"], testTimeout: 15_000, hookTimeout: 15_000 },
    plugins: [{ name: "opus-faults", enforce: "pre", transform(code, id) {
      const path = id.split("/services/backend/src/")[1];
      if (!path) return;
      let s = code;
      const swap = (from, to) => {
        const out = s.replace(from, () => to);
        if (out === s) throw Error(`no hit in ${path}: ${from}`);
        s = out;
      };
      if (path === "staff/read.ts" && readFaults[name]) {
        readFaults[name](swap, code);
        s += `\nconsole.log("OPUS fault loaded ${name}");\n`;
      }
      if (path === "staff/codes.ts" && codeFaults[name]) {
        swap(...codeFaults[name]);
        s += `\nconsole.log("OPUS fault loaded ${name}");\n`;
      }
      if (path === "staff/rest.test.ts") {
        if (plans[name]) swap(LOADED, `${LOADED} await loader.query(${JSON.stringify(plans[name])}); console.log("OPUS plan ${name}");`);
        if (name === "noanalyze") swap(LOADED, `console.log("OPUS plan noanalyze");`);
        if (flags.includes("old")) {
          swap(/const readByPlan = [\s\S]*?\n  \};\n/, `const readByPlan = (node: PlanNode): number => (node["Relation Name"] === undefined ? 0 : (node["Actual Rows"]
            + Number(node["Rows Removed by Filter"] ?? 0) + Number(node["Rows Removed by Index Recheck"] ?? 0)) * node["Actual Loops"])
            + (node.Plans ?? []).reduce((sum, child) => sum + readByPlan(child), 0);\n`);
          s += `\nconsole.log("OPUS old counter");\n`;
        }
        swap("const { rows } = await rowsRead(loader, () => t.shown(inForce(t.pool, staff, 79)));",
          `const began = performance.now(); await t.shown(inForce(t.pool, staff, 79));
           console.log("OPUS one answer ms", Math.round(performance.now() - began), "reports", last.list.map((p) => p.reports).join());
           const { rows } = await rowsRead(loader, () => t.shown(inForce(t.pool, staff, 79))); console.log("OPUS rows", "${mode}", rows);`);
      }
      if (path === "staff/codes.test.ts") {
        if (flags.includes("old")) swap("client.release(discard)", "client.release()");
        swap("release: (discard?: boolean) => ", `release: (discard?: boolean) => console.log("OPUS discard", discard) as never ?? `);
        swap("const own = new Client(", "const began = performance.now(); const own = new Client(");
        swap("await own.end();", `await own.end(); console.log("OPUS cleanup ms ${mode}", Math.round(performance.now() - began));`);
      }
      return { code: s, map: null };
    } }],
  };
};
