// Changes src/auth/replace.ts in memory only. FAULT=second503: every second closing answers 503 at once and is rolled back.
// KEY=own: the shared key (0, 0) becomes a key of this review, so that holding it blocks nobody else's suite.
const OWN_KEY = "pg_advisory_xact_lock(-1581, 1581)";
const BEFORE_CLOSING = '  await db.query("DELETE FROM sessions WHERE account_id = $1", [old.id]);';
const FAULT = '  globalThis.closings1581 = (globalThis.closings1581 ?? 0) + 1;\n  if (globalThis.closings1581 % 2 === 0) throw new HttpError(503, "internal");\n';

function changed(code, from, to) {
  if (code.split(from).length !== 2) throw new Error(`expected exactly once: ${from}`);
  return code.replace(from, () => to);
}

export default {
  plugins: [{
    name: "review-1581",
    enforce: "pre",
    transform(code, id) {
      if (!id.split("?")[0].endsWith("/src/auth/replace.ts")) return undefined;
      const keyed = process.env.KEY === "own" ? changed(code, "pg_advisory_xact_lock(0, 0)", OWN_KEY) : code;
      const out = process.env.FAULT === "second503" ? changed(keyed, BEFORE_CLOSING, FAULT + BEFORE_CLOSING) : keyed;
      console.log(`review-1581: replace.ts changed in memory, FAULT=${process.env.FAULT ?? "none"}`);
      return { code: out, map: null };
    },
  }],
  server: { fs: { strict: false } },
  test: {
    globals: true, testTimeout: 60_000, hookTimeout: 15_000,
    include: ["src/**/*.test.ts", "../../../../data/t041-s5c3e-opus-r1/*.test.ts"],
  },
};
