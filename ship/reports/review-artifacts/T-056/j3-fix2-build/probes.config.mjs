// T-056 J3 R2. All changes are load-time only. No global Promise or timer patches.
const T = "/src/files/receive.test.ts", H = "/src/files/test-receive.ts", R = "/src/files/receive.ts";
const scenarios = {
  // Standalone reproduction: second checkout fails immediately while first real checkout is outstanding.
  reverse: [
    [T, "const [first, second] = await occupy(preAuth, 2);", `
    const connect = preAuth.connect.bind(preAuth);
    preAuth.on("acquire", () => console.log("checkout succeeded"));
    preAuth.on("release", () => console.log("checkout released"));
    vi.spyOn(preAuth, "connect").mockImplementationOnce(() => connect()).mockRejectedValueOnce(Error("second checkout failed"));
    const [first, second] = await occupy(preAuth, 2);`],
    [H, "back.forEach((give) => give());", 'back.forEach((give) => give()); console.log("registered at cleanup",back.length);'],
    [H, "back.push(release);", 'back.push(release); console.log("release registered");'],
  ],
  timing: [
    [T, 'it("counts this body and not the connection: a body that stops is cut after the first seconds", async () => {',
     `it.each(Array.from({length: 100}, (_, i) => [i, i < 50 ? 0 : 900]))("counts this body and not the connection #%i sign-in %i", async (_, delay) => {
       globalThis.extra = delay;`],
    [R, "() => requestSession(preAuth, request)", 'async () => { if (globalThis.extra) await new Promise(ok => setTimeout(ok, globalThis.extra)); return requestSession(preAuth, request); }'],
    [T, "expect(reply.at - started).toBeGreaterThan(250);", 'console.log("MEASURE", globalThis.extra, reply.at-started); expect(reply.at - started).toBeGreaterThan(250);'],
  ],
  faults: [
    [T, 'it("counts this body and not the connection: a body that stops is cut after the first seconds", async () => {',
     `it.each(["connection", "early", "smallDrift"])("counts this body and not the connection %s", async (speed) => {
       globalThis.speedTest = speed;
       onTestFinished(() => {globalThis.speedTest = undefined});`],
    ["/src/files/receive-parts.ts", "|| got > times", '|| (globalThis.speedTest === "connection" ? payload.socket.bytesRead : got) > times'],
    ["/src/files/receive-parts.ts", "}, times.tickMs);", '}, globalThis.speedTest === "early" ? 60 : globalThis.speedTest === "smallDrift" ? 90 : times.tickMs);'],
    [T, "expect(reply.at - started).toBeGreaterThan(250);", 'console.log("elapsed",globalThis.speedTest,reply.at-started); expect(reply.at - started).toBeGreaterThan(250);'],
    // Verify the original partial order and count releases through normal manual return + cleanup.
    [T, 'it("asks nothing further for a phone that left while the sign-in waited for a connection", async () => {',
     `it.each(["normal", "partial", "reverse"])("asks nothing further for a phone that left while the sign-in waited for a connection %s", async (mode) => {`],
    [T, "const [first, second] = await occupy(preAuth, 2);", `
    const connect = preAuth.connect.bind(preAuth);
    preAuth.on("acquire", () => console.log("checkout succeeded",mode));
    preAuth.on("release", () => console.log("checkout released",mode));
    if (mode !== "normal") {
      const spy = vi.spyOn(preAuth, "connect").mockImplementationOnce(() => connect());
      if (mode === "partial") spy.mockImplementationOnce(() => new Promise((_, no) => setTimeout(() => no(Error("second checkout failed late")),150)));
      else spy.mockRejectedValueOnce(Error("second checkout failed immediately"));
    }
    const [first, second] = await occupy(preAuth, 2);`],
    [H, "back.forEach((give) => give());", 'back.forEach((give) => give()); console.log("registered at cleanup", back.length, "busy", preAuth.totalCount-preAuth.idleCount);'],
    [H, "back.push(release);", 'back.push(release); console.log("release registered");'],
    [H, "preAuth.end(), files.end()]);", 'preAuth.end(), files.end()]); console.log("all pools ended");'],
    [T, "await reach(reached.opened);\n    to.leave();", 'await reach(reached.opened); throw Error("probe save");'],
    [T, "await reach(reached.opened);\n    expect(await to.closed", 'await reach(reached.opened); throw Error("probe total"); expect(await to.closed'],
    [T, 'it("counts an upload in the minute, and as no question and no download", async () => {',
      'it.each([10, 30, 3600, 60])("counts an upload in the minute %i", async (seconds) => { globalThis.windowTest = seconds;'],
    ["/src/limits.ts", "fileQuestions: 3_600, filesStranger", "get uploads() {return globalThis.windowTest}, fileQuestions: 3_600, filesStranger"],
    [T, 'const ttl = await redis.ttl(key("uploads"));', 'const ttl = await redis.ttl(key("uploads")); console.log("observed TTL", ttl);'],
    [T, 'it("gives a file that was sent in out again, to its owner and to nobody else", async () => {',
      'it.each([200,404])("gives a file that was sent in out again %i", async (status) => { globalThis.statusTest = status;'],
    [T, 'body = randomBytes(1_000)', 'body = Buffer.alloc(1_000, "J3_PROBE_")'],
    ["/src/app.ts", "{ files: pools.files, admit, kinds: fileKinds }", '{ files: pools.files, admit, kinds: fileKinds.map(k=>({...k,read:()=>"true"})) }'],
    ["/src/files/give.ts", "return reply.headers(HEADERS)", 'if (row.quota !== "own") { console.log("file carried",row.bytes.length,globalThis.statusTest); reply.code(globalThis.statusTest); } return reply.headers(HEADERS)'],
    // First the head unaltered, then a test-only observer. Only the selected cases change the refresh or delay.
    [T, 'import { Admission } from "../admission.js";', 'import * as db from "../db.js"; import { Admission } from "../admission.js";'],
    [T, 'it("asks an old sum anew once for all who wait", async () => {', `
    it.each([[false,0],[false,1400],[false,2400],[true,-1],[true,1400],[true,2400],["reject",-1],["reject",1400],["reject",2400]])("asks an old sum anew once for all who wait observer=%s delay=%i", async (observe,delay) => {
      globalThis.splitTest = delay;
      onTestFinished(() => {globalThis.splitTest = undefined});
      class Sum<T> extends Promise<T> {}
      const calls = vi.spyOn(Sum.prototype, "then"), one = db.one;
      if (observe === true) vi.spyOn(db, "one").mockImplementation((...args) => {
        const row = one(...args);
        return args[1].includes("sum(size)") ? Sum.resolve(row) : row;
      });`],
    [T, 'const count = (part: string, of = held.asked)', `
      if (observe === "reject") {
        const query = held.pool.query.bind(held.pool);
        Object.assign(held.pool, { query: async (sql: string, args: unknown[]) => {
          const row = await query(sql, args);
          if (sql.includes("sum(size)")) throw Error("held sum failed");
          return row;
        }});
      }
      const count = (part: string, of = held.asked)`],
    [T, 'expect(count("sum(size)")).toBe(1);', `expect(count("sum(size)")).toBe(1);
      if (observe === "reject") {
        held.open();
        for (const to of phones) expect(await answerOf(to)).toBe("500 internal");
        expect(count("sum(size)")).toBe(1);
        return;
      }
      if (observe === true) {
        const waits = calls.mock.contexts.filter((_, i) => { const [yes,no] = calls.mock.calls[i]!; return yes && no; });
        console.log("pending waiters", waits.length);
        expect(waits.length).toBe(2);
        expect(waits[0] === waits[1]).toBe(true);
      }`],
    [R, "let sum: { at: number;", "let keys = 0; let sum: { at: number;"],
    [R, "[owner, kind.name, key]));", `[owner, kind.name, key]).then(async row => {
      if (++keys === 2 && globalThis.splitTest > 0) {
        const delay = globalThis.splitTest;
        await new Promise(ok=>setTimeout(ok,delay));
        console.log("second key released",delay);
      }
      return row;
    }));`],
    [R, "} while (performance.now() - hint.at >= times.sumMs);",
      "} while (performance.now() - hint.at >= times.sumMs && (!(globalThis.splitTest >= 0) || (sum = undefined, true)));"],
  ],
};
const mode = process.env.SCENARIO;
if (!scenarios[mode]) throw Error("unknown probe");
export default {
 root: "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/services/backend",
 test: { testTimeout: 15000, hookTimeout: 15000 },
 plugins: [{name:"astra-j3-r2",enforce:"pre",transform(input,id) {
   let code = input;
   for (const [file,from,to] of scenarios[mode]) if(id.endsWith(file)) {
     if (code.split(from).length !== 2) throw Error("expected exactly one: "+from);
     code = code.replace(from, () => to);
     console.log("LOADED",mode,file,from.slice(0,32));
   }
   if (code!==input) return code;
 }}]
};
