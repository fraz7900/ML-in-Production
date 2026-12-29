// Scratch only: changes source text while vitest loads it. FAULT picks the change; nothing on disk is edited.
const lookup = "() => lookup(scope.pools.preAuth, scope.signal)";
// Each lookup of the line takes this much longer, as on a slow computer.
const slow = (ms) => ["/src/admission.ts", lookup,
  `async () => { await new Promise((done) => setTimeout(done, ${ms})); return lookup(scope.pools.preAuth, scope.signal); }`];
const CHANGES = {
  repeat: ["/src/files/receive.test.ts", 'it("keeps 300 strangers off the connections of chat", async () => {',
    'it("keeps 300 strangers off the connections of chat", { repeats: 19 }, async () => { console.log("RUN300");'],
  slow60: slow(60),
  slow135: slow(135),
  noforget: ["/src/auth/barred.ts", 'error.code === "suspended" && tokenHash) line?.forget(tokenHash);',
    'error.code === "suspended" && tokenHash) void line;'],
  noline: ["/src/admission.ts", "const session = await scope.line.run(",
    "const session = db === scope.pools.preAuth ? await lookup(scope.pools.preAuth, scope.signal) : await scope.line.run("],
  foreground: ["/src/admission.ts", lookup,
    "() => lookup(db === scope.pools.preAuth ? scope.pools.foreground : scope.pools.preAuth, scope.signal)"],
  refuses: ["/src/auth/sign-in-line.ts", "[...queue].filter((waiter) => waiter.keyHash === keyHash).length < perKey",
    "[...queue].length < perKey"],
};
const [file, from, to] = CHANGES[process.env.FAULT];

export default {
  test: { testTimeout: 15_000, hookTimeout: 15_000 }, // as in services/backend/vitest.config.ts
  plugins: [{
    name: "fault",
    enforce: "pre",
    transform(code, id) {
      if (!id.split("?")[0].endsWith(file)) return;
      if (code.split(from).length !== 2) throw new Error("fault text not found once");
      console.log(`FAULT APPLIED ${process.env.FAULT}`);
      return code.replace(from, to);
    },
  }],
};
