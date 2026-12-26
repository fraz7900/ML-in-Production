// Can the reader be told "done" when it was not, or "nothing was done" when it was? The command's connections go through a
// proxy that fails at a chosen statement of the decision (the technique of the K2c and K3a reviews), through the whole menu.
import { connect, createServer, type AddressInfo } from "node:net";

import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { createAppPool } from "@src/app.js";
import { suspend } from "@src/staff/decide.js";

import { delay, kit, RULES, say, type Kit } from "./kit.js";

type Fault = "drop before" | "drop after" | "answer never" | "answer late";
let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
beforeEach(async () => {
  await k.empty();
  // A preserved report of the case before cannot be deleted: it leaves the open list instead.
  await k.sql("UPDATE reports SET opened_at = now(), closed_at = now(), closed_by = 's9', outcome = 'no_breach' WHERE closed_at IS NULL");
});

async function through(fault: Fault, text: string) {
  const target = new URL(k.suite.config.DATABASE_URL);
  let [armed, hit] = [false, false];
  const server = createServer((client) => {
    const upstream = connect(Number(target.port || 5432), target.hostname);
    let mute = false;
    const kept: Buffer[] = [];
    client.on("error", () => undefined);
    upstream.on("error", () => undefined);
    client.on("data", (data) => {
      if (armed && !hit && data.includes(text)) {
        hit = true;
        if (fault === "drop before") { client.destroy(); upstream.destroy(); return; }
        mute = true;
        upstream.write(data);
        if (fault === "drop after") setTimeout(() => { client.destroy(); upstream.destroy(); }, 200);
        if (fault === "answer late") setTimeout(() => { mute = false; for (const one of kept) client.write(one); }, 1_000);
        return;
      }
      upstream.write(data);
    });
    upstream.on("data", (data) => { if (mute) kept.push(data); else client.write(data); });
    client.on("close", () => upstream.destroy());
    upstream.on("close", () => client.destroy());
  });
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const url = new URL(target);
  url.hostname = "127.0.0.1";
  url.port = String((server.address() as AddressInfo).port);
  const pool = createAppPool(url.href, 2);
  return { pool, arm: () => { armed = true; }, hit: () => hit,
    end: async () => { await pool.end().catch(() => undefined); server.close(); } };
}

const LOG = "INSERT INTO staff_log";
const PLACES: Record<string, string[]> = {
  suspend: ["BEGIN", "pg_advisory_xact_lock", "UPDATE accounts SET status", "friend_requests", LOG, "RELEASE SAVEPOINT", "COMMIT"],
  ban: ["UPDATE accounts SET status", LOG, "COMMIT"],
  lift: ["FROM calls WHERE state", "UPDATE accounts SET status", LOG, "COMMIT"],
  preserve: ["UPDATE reports", LOG, "COMMIT"],
  close: ["UPDATE reports", LOG, "COMMIT"],
};
const FAULTS: Fault[] = ["drop before", "drop after", "answer never", "answer late"];

for (const [word, places] of Object.entries(PLACES)) {
  it.each(places.flatMap((place) => FAULTS.map((fault) => [fault, place] as const)))(`${word}: %s at %s`, async (fault, place) => {
    const [a, b] = [await k.people.person(), await k.people.person()];
    const id = await k.report(a, b);
    if (word === "lift") await suspend(k.services, "s2", b.accountId, RULES);
    const before = (await k.decided()).filter((line) => line.startsWith("s1")).length;
    const way = await through(fault, place);
    const go = async () => { way.arm(); return word; };
    // After a lost connection the menu may fall back to the list or to the first menu: "b" there is no choice, so it is
    // harmless, and "q" leaves.
    const typed = word === "lift" ? ["2", "1", go] : word === "close" ? ["1", "1", "c", "1", "Seen.", go]
      : word === "preserve" ? ["1", "1", "p", go] : ["1", "1", word === "ban" ? "x" : "s", "1", go];
    const printed: string[] = [];
    const answers = [...typed];
    const { runMenu } = await import("@src/staff/menu.js");
    const { decisionsOn } = await import("@src/staff/decisions.js");
    await runMenu({ pool: way.pool, reader: { staff: "s1" }, retentionDays: 30, adultsOnly: false, act: decisionsOn(way.pool, "s1"), terminal: {
      width: () => 80, print: (out) => { printed.push(...out); }, clear: () => undefined,
      ask: async (prompt) => {
        const one = answers.shift();
        if (one === undefined) return prompt === "> " ? "q" : "b";
        const answer = typeof one === "string" ? one : await one();
        printed.push(`[${answer}]`);
        return answer;
      } } });
    await delay(300);
    const stored = word === "lift" ? (await k.row(b.accountId)).status === "active"
      : word === "preserve" ? (await k.sql("SELECT preserved AS is FROM reports WHERE id = $1", [id]))[0].is
      : word === "close" ? (await k.sql("SELECT closed_at IS NOT NULL AS is FROM reports WHERE id = $1", [id]))[0].is
      : (await k.row(b.accountId)).status !== "active";
    const lines = (await k.decided()).filter((line) => line.startsWith("s1")).length - before;
    await way.end();
    const after = printed.slice(printed.lastIndexOf(`[${word}]`) + 1).join("\n");
    const told = [/Done\.|Closed\./, /Nothing was done/, /not known/].map((one) => one.test(after));
    const now = /Now the [^\n]*|What is true now[^\n]*/.exec(after)?.[0] ?? "";
    say("CUT", `${word} | ${fault} | ${place} | hit ${way.hit()} | stored ${stored} lines ${lines} | done ${told[0]} nothing ${told[1]} unknown ${told[2]} | ${now}`);
    if (told.filter(Boolean).length !== 1 || lines !== (stored ? 1 : 0)) {
      say("CUT PRINTED", { word, fault, place, after, row: await k.sql("SELECT preserved, closed_at, outcome FROM reports WHERE id = $1", [id]) });
    }
    expect(way.hit()).toBe(true);
    expect(lines).toBe(stored ? 1 : 0);
    if (told[0]) expect(stored).toBe(true);
    if (told[1]) expect(stored).toBe(false);
    expect(told.filter(Boolean).length).toBe(1);
  });
}
