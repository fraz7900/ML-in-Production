// F-T-041-2044: how long a yes holds the row of its request when its insert waits for a call that never commits.
const AT = "  it(\"judges the time after it has the row\"";
const PROBE = `  it("PROBE 2044", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    const end = await otherCall(b!);
    const role = s.role("yes");
    // The harness pools set no server limit; production's pool does (app.ts), so give this role the same.
    role.pool.on("connect", (c) => { void c.query("SET statement_timeout = 12000"); });
    const from = Date.now();
    let repliedAfter = 0;
    const saying = await s.park(role, () => yes(b!, id, role));
    void saying.promise.then(() => { repliedAfter = Date.now() - from; });
    const watch = await suite.pool.connect();
    await watch.query("SET statement_timeout = 30000");
    await watch.query({ text: "SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", values: [id], query_timeout: 35000 });
    const rowFree = Date.now() - from;
    await watch.query("RESET statement_timeout");
    watch.release();
    const reply = await saying.promise;
    process.stdout.write("PROBE rowFreeAfterMs=" + rowFree + " reply=" + reply.statusCode + " " + reply.body
      + " repliedAfterMs=" + repliedAfter +" status=" + await statusOf(id) + "\\n");
    await end("ROLLBACK");
  }, 40_000);

`;

export const FAULTS = {
  "probe-2044": { tests: ["src/talk/accept.test.ts", "-t", "PROBE 2044"], edits: [["talk/accept.test.ts", AT, PROBE + AT]] },
};
