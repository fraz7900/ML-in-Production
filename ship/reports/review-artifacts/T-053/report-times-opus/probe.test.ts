// Review probes for T-053 report-times (Opus). Not for the repository.
import { randomUUID } from "node:crypto";
import { newOpaqueId } from "@yaarian/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.ts";
import { RateLimiter } from "@src/limits.ts";
import { readConfig } from "@src/config.ts";
import { idleMedia } from "@src/pair-lock-harness.ts";
import { decisionsOn } from "@src/staff/decisions.ts";
import { runMenu } from "@src/staff/menu.ts";
import { listReports } from "@src/staff/read.ts";
import { livePairOf, readReport } from "@src/staff/report.ts";
import { ago, readFixtures as newFixtures } from "@src/staff/test-read-fixtures.ts";
import { callPeople } from "@src/test-call-ends.ts";
import { readFixtures as oldFixtures } from "./old-fixtures.ts";

const LOW = "rpt_000000000000000000000000";
const HIGH = "rpt_zzzzzzzzzzzzzzzzzzzzzzzz";
const HOUR = 3_600_000;

type Fixtures = ReturnType<typeof newFixtures>;

async function play(t: Fixtures, words: string[], account: string) {
  const pages: string[] = [];
  let lines: string[] = [];
  await runMenu({
    pool: t.pool, reader: { staff: "s1", account }, retentionDays: 30, adultsOnly: false, invitationRequired: true,
    act: decisionsOn(t.pool, "s1"),
    terminal: {
      width: () => 80,
      print: (printed: string[]) => { lines.push(...printed); },
      clear: () => { pages.push(lines.join("\n")); lines = []; },
      ask: async (prompt: string) => {
        const word = words.shift();
        if (word === undefined) throw new Error(`Unexpected question: ${prompt}`);
        return word;
      },
    },
  } as unknown as Parameters<typeof runMenu>[0]);
  return [...pages, lines.join("\n")];
}

// The body of "782", with the two reports given fields. "ok" when its assertions would hold, else which marker was shown.
async function test782(t: Fixtures, first: object, second: object): Promise<string> {
  const [a, b] = [await t.account(), await t.account()];
  await t.report(a, b, { text: "FirstReportMarker", ...first });
  await t.report(a, b, { text: "SecondReportMarker", ...second });
  const out = await play(t, ["1", "1", "yes", "m", "no", "", "b", "b", "q"], a.id);
  await t.sql("DELETE FROM reports");
  const seen = out.filter(Boolean).filter((page) => page.includes("Not read."));
  if (seen.length !== 2) return `screens:${seen.length}`;
  const first2 = seen.every((s) => s.includes("FirstReportMarker") && !s.includes("SecondReportMarker"));
  const second2 = seen.every((s) => s.includes("SecondReportMarker") && !s.includes("FirstReportMarker"));
  return first2 ? "ok" : second2 ? "second shown" : "mixed";
}

const times = async (t: Fixtures) =>
  (await t.sql("SELECT id, created_at FROM reports")) as { id: string; created_at: Date }[];

afterEach(() => { vi.restoreAllMocks(); });

describe("782 on this head", () => {
  const t = newFixtures();

  it("Q1 which times and ids make 782 fail", async () => {
    const base = ago(1).getTime();
    const at = (ms: number) => ({ created_at: new Date(base + ms) });
    const result = {
      tieFirstIdLow: await test782(t, { id: LOW, ...at(0) }, { id: HIGH, ...at(0) }),
      tieFirstIdHigh: await test782(t, { id: HIGH, ...at(0) }, { id: LOW, ...at(0) }),
      oneMsLaterWorstIds: await test782(t, { id: HIGH, ...at(0) }, { id: LOW, ...at(1) }),
      oneMsEarlierBestIds: await test782(t, { id: LOW, ...at(0) }, { id: HIGH, ...at(-1) }),
    };
    console.log("Q1", JSON.stringify(result));
    expect(result).toEqual({ tieFirstIdLow: "ok", tieFirstIdHigh: "second shown", oneMsLaterWorstIds: "ok",
      oneMsEarlierBestIds: "second shown" });
  });

  it("Q1 default times with the worst ids: 782 always holds", async () => {
    for (let i = 0; i < 15; i++) expect(await test782(t, { id: HIGH }, { id: LOW })).toBe("ok");
  });

  it("Q1 time zones and rounding: the stored order is the order of the instants", async () => {
    // Both sides of the autumn change, one millisecond apart, sent by a process in a zone with that change.
    const zone = process.env.TZ;
    const [a, b] = [await t.account(), await t.account()];
    try {
      for (const [tz, edge] of [["America/New_York", "2026-11-01T06:00:00.000Z"], ["Europe/Berlin", "2026-10-25T01:00:00.000Z"]]) {
        process.env.TZ = tz;
        const turn = new Date(edge!).getTime();
        await t.report(a, b, { id: HIGH, created_at: new Date(turn - 1) });
        await t.report(a, b, { id: LOW, created_at: new Date(turn) });
        const rows = await t.sql("SELECT id, extract(epoch FROM created_at) * 1000 AS ms FROM reports ORDER BY created_at, id");
        expect(rows.map((r) => [r.id, Number(r.ms)])).toEqual([[HIGH, turn - 1], [LOW, turn]]);
        await t.sql("DELETE FROM reports");
      }
    } finally {
      if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
    }
  });
});

// The same questions to both helpers.
async function ask(t: Fixtures) {
  const [a, b] = [await t.account(), await t.account()];
  const real = Date.now;
  let skew = 0;
  let frozen: number | undefined;
  vi.spyOn(Date, "now").mockImplementation(() => (frozen ?? real()) + skew);
  const ids: string[] = [];
  const ahead: number[] = [];
  const write = async () => {
    ids.push(await t.report(a, b));
    const last = (await times(t)).find((r) => r.id === ids.at(-1))!;
    ahead.push(last.created_at.getTime() - ago(1).getTime());
    return last.created_at.getTime();
  };
  const rising = (list: number[]) => list.every((v, i) => i === 0 || v > list[i - 1]!);
  frozen = real();
  const still: number[] = [];
  for (let i = 0; i < 20; i++) still.push(await write());
  frozen = undefined;
  const back: number[] = [await write()];
  for (const step of [-1, -50, -5_000, -2 * HOUR]) { skew = step; back.push(await write()); }
  skew = 0;
  const after = [await write(), await write()];
  const given = new Date(real() - 5 * HOUR - 0.5);
  const id = await t.report(a, b, { created_at: given });
  const kept = (await times(t)).find((r) => r.id === id)!.created_at.getTime() === given.getTime();
  const next = await write();
  vi.restoreAllMocks();
  return { still: rising(still), back: rising(back), after: rising([...back, ...after, next]), kept,
    aheadStill: Math.max(...ahead.slice(0, 20)), aheadAtEnd: ahead.at(-1) };
}

describe("Q2 the helper of this head", () => {
  const t = newFixtures();
  it("always rises, keeps a given time, and does not run far ahead", async () => {
    const got = await ask(t);
    console.log("Q2 new", JSON.stringify(got));
    expect(got).toMatchObject({ still: true, back: true, after: true, kept: true });
  });
  it("natural speed: 2000 reports never share a time", async () => {
    const [a, b] = [await t.account(), await t.account()];
    let ahead = 0;
    for (let i = 0; i < 2000; i++) {
      const before = ago(1).getTime();
      const id = await t.report(a, b);
      if (i % 200 === 0) ahead = Math.max(ahead, (await times(t)).find((r) => r.id === id)!.created_at.getTime() - before);
    }
    const [{ n }] = await t.sql("SELECT count(*)::int - count(DISTINCT created_at)::int AS n FROM reports") as [{ n: number }];
    console.log("Q2 new natural", JSON.stringify({ shared: n, ahead }));
    expect(n).toBe(0);
  });
});

describe("Q2 the helper of the base", () => {
  const t = oldFixtures() as unknown as Fixtures;
  it("the old one does not rise", async () => {
    const got = await ask(t);
    console.log("Q2 old", JSON.stringify(got));
    expect(got).toMatchObject({ still: false, back: false });
  });
  it("natural speed: how often 782's two reports share a time", async () => {
    const [a, b] = [await t.account(), await t.account()];
    let ties = 0;
    for (let i = 0; i < 1000; i++) {
      await t.report(a, b); await t.report(a, b);
      ties += Number((await t.sql("SELECT count(DISTINCT created_at)::int AS n FROM reports"))[0].n === 1);
      await t.sql("DELETE FROM reports");
    }
    console.log("Q2 old natural: pairs with one time", ties, "of 1000");
  });
  it("782 on the old helper with a still clock and the worst ids", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.now());
    const got = await test782(t, { id: HIGH }, { id: LOW });
    console.log("Q1 old helper, still clock:", got);
    expect(got).toBe("second shown");
  });
});

describe("Q4 and Q5 the product's own route", () => {
  const t = newFixtures();
  it("two reports of one person about one other may share a time, and every reading keeps one order", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined as never);
    const app = buildApp({ config: readConfig({ ...process.env, DATABASE_URL: t.url }), pool: t.pool,
      redisPrefix: randomUUID(), media: idleMedia });
    try {
      await app.ready();
      const people = callPeople(app, t.pool);
      const [a, b] = [await people.person(), await people.person()];
      const send = () => people.send("POST", "/v1/reports", a, { targetAccountId: b.accountId, context: "profile", category: "other" });
      const tiesNow = async () => Number((await t.sql(
        "SELECT count(*)::int - count(DISTINCT created_at)::int AS n FROM reports"))[0].n);
      const gaps: number[] = [];
      for (let i = 0; i < 300; i++) expect((await send()).statusCode).toBe(204);
      const inRow = (await t.sql("SELECT created_at FROM reports ORDER BY created_at, id")).map((r) => r.created_at.getTime());
      for (let i = 1; i < inRow.length; i++) gaps.push(inRow[i]! - inRow[i - 1]!);
      const sequential = { ties: await tiesNow(), smallestGapMs: Math.min(...gaps) };
      await t.sql("DELETE FROM reports");
      for (let i = 0; i < 30; i++) await Promise.all(Array.from({ length: 8 }, send));
      const together = await tiesNow();
      const staff = { staff: "s1" };
      const expected = (await t.sql("SELECT id FROM reports ORDER BY created_at, id")).map((r) => r.id as string);
      for (let i = 0; i < 5; i++) {
        // New row versions between the readings, so that the heap order is not the reason.
        await t.sql("UPDATE reports SET opened_at = now() WHERE id = ANY($1)", [expected.filter((_, n) => n % 5 === i)]);
        const list = await t.shown(listReports(t.pool, staff));
        expect(list.list[0]!.reportId).toBe(expected[0]);
        expect(await t.shown(livePairOf(t.pool, staff, expected[7]!))).toEqual(expected);
        expect((await t.shown(readReport(t.pool, staff, expected[3]!, { logOpen: false }) as never) as { samePair: string[] }).samePair)
          .toEqual(expected);
      }
      console.log("Q4", JSON.stringify({ sequential, together, reports: expected.length }));
    } finally {
      await app.close();
    }
  });
  it("ids are distinct, so created_at and id leave no two rows equal", async () => {
    const [pk] = await t.sql(`SELECT count(*)::int AS n FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
      WHERE i.indrelid = 'reports'::regclass AND i.indisprimary AND a.attname = 'id' AND i.indnatts = 1`);
    const [col] = await t.sql(`SELECT COALESCE(c.collisdeterministic, true) AS ok FROM pg_attribute a LEFT JOIN pg_collation c ON c.oid = a.attcollation
      WHERE a.attrelid = 'reports'::regclass AND a.attname = 'id'`);
    expect([pk.n, col.ok, newOpaqueId("rpt").length]).toEqual([1, true, 28]);
  });
});
