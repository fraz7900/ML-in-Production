// T-056 J3 round 2, Opus review: faults and probes put in while the source loads. FAULT names them (comma), OLD=1 takes
// the round-1 head's two test files. Each text must stand exactly once; a line PLANTED proves each edit.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../projects/yaarian/services/backend/", import.meta.url));
const OLD_HEAD = "aae1364063278f1a36887f09bdbc394c5b1e142c";
const R = "/src/files/receive.ts", P = "/src/files/receive-parts.ts", G = "/src/files/give.ts";
const APP = "/src/app.ts", LIMITS = "/src/limits.ts";
const T = "/src/files/receive.test.ts", H = "/src/files/test-receive.ts";

const SIGN = "() => requestSession(preAuth, request)";
const LOOK = `await still(admit(reply, ${SIGN}));`;
const wait = (ms) => `await new Promise((go) => setTimeout(go, ${ms}));`;
const slow = (ms) => [[R, SIGN, `async () => { ${wait(ms)} return requestSession(preAuth, request); }`]];
const windowOf = (s) => [[LIMITS, "{ accountDeletion: 3_600, bioWrites", `{ uploads: ${s}, accountDeletion: 3_600, bioWrites`]];
const alsoCounts = (rule) => [[R, 'await still(rate.check("uploads", owner));',
  `await still(rate.check("uploads", owner)); await still(rate.check("${rule}", owner));`]];

// 720. RESET: each who waited on the old sum throws the common one away. KEY: the end of the key's question.
const RESET = [R, "} while (performance.now() - hint.at >= times.sumMs);",
  "} while (performance.now() - hint.at >= times.sumMs && (sum = undefined, true));"];
const KEY = "[owner, kind.name, key]));\n    if (known) return session;\n";
const secondLate = (ms) => [R, "[owner, kind.name, key]));\n",
  `[owner, kind.name, key]).then(async (row) => { if ((globalThis.keys = (globalThis.keys ?? 0) + 1) === 2) { ${wait(ms)} } return row; }));\n`];
const AGED = `    await pause(2_100);
    held.open();
    for (const to of phones) expect(await answerOf(to)).toBe("503 files_full");
    expect(count("sum(size)")).toBe(2);
`;
// The event I propose: the second sum fails, so whoever was not among the waiters asks a third.
const FAILING = `    const real = held.pool.query.bind(held.pool) as (text: string, values?: unknown[]) => Promise<unknown>;
    // The anew asked sum fails: all who waited hear it, and one who comes only afterwards asks a third.
    Object.assign(held.pool, { query: async (text: string, values?: unknown[]) => {
      const answer = await real(text, values);
      if (text.includes("sum(size)")) throw new Error("no");
      return answer;
    } });
    await pause(2_100);
    held.open();
    expect(await Promise.all(phones.map(answerOf))).toEqual(["500 internal", "500 internal"]);
    expect(count("sum(size)")).toBe(2);
`;

// 723. Which connection fails, and how. The rest stays as it is in the file.
const connects = (code) => [H, "() => pool.connect()", `(_, i) => (${code})`];
const no = (ms) => `new Promise<never>((_, bad) => setTimeout(() => bad(new Error("probe checkout")), ${ms}))`;
const NATURAL = 'createAppPool(url.replace(/\\/[^/?]+(\\?|$)/, "/no_such_db$1"), 1).connect()';
const occupyTests = (n) => [T, 'describe.skipIf(skipDbTests)("T-056 A6: smaller gaps (requires compose)", () => {',
  `describe("probe occupy", () => {
  useReceiveSuite();
  it.each(Array.from({ length: ${n} }, (_, n) => n))("probe %s", async () => {
    const { preAuth, occupy } = await server();
    await occupy(preAuth, 2);
  });
  it("probe after", async () => { expect((await stored()).files).toBe(0); });
});
describe.skipIf(skipDbTests)("T-056 A6: smaller gaps (requires compose)", () => {`];
const BUSY = [H, "    back.forEach((give) => give());\n",
  `    back.forEach((give) => give());
    console.log("PROBE after giving back: known", back.length, "still out", preAuth.totalCount - preAuth.idleCount);
    const began = performance.now();
    setTimeout(() => console.log("PROBE one second later: known", back.length, "still out", preAuth.totalCount - preAuth.idleCount), 1_000).unref();
    void Promise.resolve().then(async () => { while (!preAuth.ended) await new Promise((go) => setTimeout(go, 5)); console.log("PROBE pool ended after", Math.round(performance.now() - began)); });
`];

const canRead = [APP, "{ files: pools.files, admit, kinds: fileKinds }",
  '{ files: pools.files, admit, kinds: fileKinds.map((k) => ({ ...k, read: () => "true" })) }'];
const marked = [T, "body = randomBytes(1_000)", 'body = Buffer.alloc(1_000, "J3_PROBE_")'];
const theirs = (code) => [G, "return reply.headers(HEADERS)", `if (row.quota !== "own") { ${code} } return reply.headers(HEADERS)`];
const FIRST = 'is cut after the first seconds", async () => {';
const END = "const end = setTimeout(() => socket.destroy(), times.totalMs);";

const FAULTS = {
  none: [],
  slow900: slow(900), slow1500: slow(1_500),
  // 712: many times, the measure written down before the file's own assertion.
  many: [[T, FIRST, 'is cut after the first seconds", { repeats: 199 }, async () => {'],
    [T, "    const reply = await to.answer();\n    expect([reply.status, reply.head.includes(\"connection: close\")]).toEqual([408, true]);",
      '    const reply = await to.answer();\n    console.log(`MS ${(reply.at - started).toFixed(1)}`);\n    expect([reply.status, reply.head.includes("connection: close")]).toEqual([408, true]);']],
  tickEarly: [[P, "* times.tickMs - times.graceMs;", "* times.tickMs - times.graceMs + times.tickMs;"]],
  noGrace: [[P, "if (counted < 0 || got", "if (got"]],
  graceTwice: [[P, "* times.tickMs - times.graceMs;", "* times.tickMs - 4 * times.graceMs;"]],
  // 721.
  window10: windowOf(10), window30: windowOf(30), window50: windowOf(50), window3600: windowOf(3_600),
  // 722: the bytes for the other person, under 404, under 200, and a 404 that says a little more.
  wrong404: [canRead, marked, theirs("reply.code(404);")],
  readTrue: [canRead, marked],
  wrong404json: [canRead, marked, theirs('reply.code(404); return { error: "not_found", held: row.bytes.toString() };')],
  // 723.
  occ1: [occupyTests(1), BUSY], occ15: [occupyTests(15), BUSY],
  secondFailsLate: [connects(`i === 0 ? pool.connect() : ${no(150)}`)],
  secondFailsNaturally: [connects(`i === 1 ? ${NATURAL} : pool.connect()`)],
  firstFailsAtOnce: [connects(`i === 0 ? ${no(0)} : pool.connect()`)],
  firstFailsNaturally: [connects(`i === 0 ? ${NATURAL} : pool.connect()`)],
  firstFailsOtherLate: [connects(`i === 0 ? ${no(0)} : new Promise((go) => setTimeout(go, 150)).then(() => pool.connect())`)],
  firstFailsOtherSlow: [[H, "() => pool.connect()",
    `(_, i) => (i === 0 ? ${no(0)} : pool.connect().then(async (c) => { await new Promise((go) => setTimeout(go, 150)); return c; }))`]],
  // The repair that I would propose: the failure is told only when all have settled.
  settled: [[H, "    return Promise.all(Array.from({ length: count }", "    const all = (Array.from({ length: count }"],
    [H, "      return release;\n    })));\n", "      return release;\n    })));\n    await Promise.allSettled(all);\n    return Promise.all(all);\n"]],
  bothFailAtOnce: [connects(no(0))],
  bothFailLate: [connects(no(150))],
  twenty: ['it("tells all who wait when the sum asked anew fails", ', 'it("asks an old sum anew once for all who wait", ',
    'it("asks nothing further for a phone that left while the sign-in waited for a connection", ']
    .map((head) => [T, `${head}async () => {`, `${head}{ repeats: 19 }, async () => {`])
    .concat([[T, '"takes no place for a phone that left %s", async', '"takes no place for a phone that left %s", { repeats: 19 }, async']]),
  // 725.
  brkSave: [[T, "await reach(reached.opened);\n    to.leave();", 'await reach(reached.opened); throw new Error("probe save");'],
    [T, "await reach(reached.opened);\n    expect(await to.closed", 'await reach(reached.opened); throw new Error("probe total"); expect(await to.closed']],
  // 720.
  joined: [[R, "const stored = () => {", "const stored = () => {\n    (globalThis as any).joined = ((globalThis as any).joined ?? 0) + 1;"],
    [T, 'it("asks an old sum anew once for all who wait", async () => {', 'it("asks an old sum anew once for all who wait", { repeats: 14 }, async () => {\n    (globalThis as any).joined = 0;'],
    [T, "    await new Promise(setImmediate);\n", "    await new Promise(setImmediate);\n    console.log(`JOINED ${(globalThis as any).joined}`);\n"]],
  reset: [RESET],
  late1400: [RESET, secondLate(1_400)], late1900: [RESET, secondLate(1_900)], late2400: [RESET, secondLate(2_400)],
  late5000: [RESET, secondLate(5_000)],
  // What a developer could write in these lines: another question, or the tries, between the key and the sum.
  question: [RESET, [R, KEY, `${KEY}    await still(one(pool, "SELECT count(*) FROM files WHERE owner_id = $1", [owner]));\n`]],
  triesAfter: [RESET, [R, '    await still(rate.check("uploads", owner));\n', ""], [R, KEY, `${KEY}    await still(rate.check("uploads", owner));\n`]],
  slowQuestion: [RESET, [R, KEY, `${KEY}    await still(one(pool, "SELECT pg_sleep(1)", []));\n`]],
  eachOwn: [[R, "if (!sum || performance.now() - sum.at >= times.sumMs) {", "if (true) {"]],
  noAnew: [[R, "} while (performance.now() - hint.at >= times.sumMs);", "} while (false);"]],
  failing: [[T, AGED, FAILING]],
  failing15: [[T, 'it("asks an old sum anew once for all who wait", async () => {', 'it("asks an old sum anew once for all who wait", { repeats: 14 }, async () => {']],
  // Round 1's, near the changed lines.
  f660: [[R, LOOK, `await admit(reply, ${SIGN});`], [R, "closeAfter(request, reply, times.cutMs);", "closeAfter(request, reply, 35);"]],
  f661: [[R, LOOK, `await admit(reply, async () => { const s = await requestSession(preAuth, request); ${wait(420)} return s; });`]],
  asQuestion: alsoCounts("fileQuestions"), asFriend: alsoCounts("filesFriend"),
  goneAlways: [[R, "if (!taken.working) lease.release();", "lease.release();"]],
  totalNever: [[R, END, "const end = setTimeout(() => undefined, times.totalMs);"]],
  totalPlusStage: [[R, END, "const end = setTimeout(() => socket.destroy(), times.totalMs + times.stageMs);"]],
};

const names = (process.env.FAULT ?? "none").split(",");
const edits = names.flatMap((name) => {
  if (!FAULTS[name]) throw new Error(`unknown fault ${name}`);
  return FAULTS[name].map((edit) => [name, ...edit]);
});

export default {
  root,
  server: { fs: { strict: false } },
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "fault", enforce: "pre",
    transform(source, id) {
      const file = id.split("?")[0];
      let code = source;
      if (process.env.OLD === "1") {
        const old = [T, H].find((path) => file.endsWith(path));
        if (old) {
          code = execFileSync("git", ["show", `${OLD_HEAD}:projects/yaarian/services/backend${old}`], { cwd: root }).toString();
          console.log(`PLANTED old ${old}`);
        }
      }
      for (const [name, path, from, to] of edits.filter(([, path]) => file.endsWith(path))) {
        if (code.split(from).length !== 2) throw new Error(`not exactly once in ${path}: ${from}`);
        code = code.replace(from, () => to);
        console.log(`PLANTED ${name} ${path}`);
      }
      return code === source ? undefined : code;
    },
  }],
};
