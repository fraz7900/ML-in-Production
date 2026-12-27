// In memory only. CASE=asis: the test as it is, 10 times 8 servers at once; says when the answer was not there yet.
// CASE=stall: the test as it is, but this process is held up for 400 ms right after the client was told to connect.
// CASE=stallfixed: the same hold-up, with a test that waits for the answer itself.
const CASE = process.env.CASE;
export default {
  test: { testTimeout: 15000, hookTimeout: 15000 },
  plugins: [{
    name: "race408",
    enforce: "pre",
    transform(source, id) {
      if (!id.endsWith("/src/upgrade.test.ts")) return;
      const head = 'it("gives a whole request a limit, and says so to the client (F-T-051-135)", async () => {';
      const start = "    const one = client(await startServer(app, 0), partial);\n    await pause(300);\n    expect(await letGo(app, 4_000)).not.toBeNull();\n" +
        '    expect(one.status()).toBe("HTTP/1.1 408 Request Timeout");\n';
      if (source.split(head).length !== 2 || source.split(start).length !== 2) throw Error("source drift");
      process.stderr.write("LOADED " + CASE + "\n");
      if (CASE === "asis") {
        const from = source.indexOf(head);
        const to = source.indexOf(start) + start.length;
        const body = `it.each(Array.from({ length: 10 }, (_, i) => [i]))("RACE408 %i", async (_i) => {
          await Promise.all(Array.from({ length: 8 }, async () => {
            const app = build();
            app.server.requestTimeout = app.server.headersTimeout = 1_000;
            const one = client(await startServer(app, 0), partial);
            await pause(300);
            const gone = await letGo(app, 4_000);
            const now = one.status(); const t = performance.now();
            while (one.status() === "" && performance.now() - t < 3000) await new Promise((r) => setImmediate(r));
            process.stderr.write("RACE " + (now === "" ? "LATE" : "atonce") + " " + one.status() + " letgo=" + Math.round(gone ?? -1) + " wait=" + (performance.now() - t).toFixed(2) + "\\n");
          }));
`;
        return source.slice(0, from) + body + source.slice(to);
      }
      const stall = "    const one = client(await startServer(app, 0), partial);\n    const waited = pause(300);\n    { const t = performance.now(); while (performance.now() - t < 400) { /* held up */ } }\n    await waited;\n";
      const rest = CASE === "stall"
        ? start.slice(start.indexOf("    expect(await letGo"))
        : '    await expect.poll(() => one.status(), { timeout: 4_000 }).toBe("HTTP/1.1 408 Request Timeout");\n    expect(await letGo(app, 4_000)).not.toBeNull();\n';
      return source.replace(head, head.replace("gives a whole", "RACE408 gives a whole")).replace(start, stall + rest);
    },
  }],
};
