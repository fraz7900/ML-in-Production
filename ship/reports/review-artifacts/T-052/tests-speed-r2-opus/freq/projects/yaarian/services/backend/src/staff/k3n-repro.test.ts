import { randomUUID } from "node:crypto";
import { INVITATION_HEADER, RegisterResponse } from "@yaarian/shared";
import type { Pool } from "pg";
import { describe, expect, it } from "vitest";

import { buildApp } from "../app.js";
import { readConfig } from "../config.js";
import { idleMedia } from "../pair-lock-harness.js";
import { callPeople } from "../test-call-ends.js";
import { skipDbTests } from "../test-db.js";
import { decisionsOn, type Decisions } from "./decisions.js";
import { runMenu, type Session } from "./menu.js";
import { readFixtures } from "./test-read-fixtures.js";

type Word = string | ((prompt: string) => Promise<string>);
const count = (text: string, needle: string) => text.split(needle).length - 1;
const pagesOf = (out: string[]) => out.filter(Boolean);

describe.skipIf(skipDbTests)("Staff command K3n reproductions", { timeout: 60_000 }, () => {
  const t = readFixtures();
  const appFor = (required: boolean) => buildApp({
    config: readConfig({ ...process.env, DATABASE_URL: t.url, INVITATION_REQUIRED: String(required) }),
    pool: t.pool, redisPrefix: randomUUID(), media: idleMedia,
  });

  async function play(words: Word[], pool = t.pool, act: Partial<Decisions> = {},
    runtime: Pick<Session, "onDecision" | "isInterrupted"> & { account?: string } = {}) {
    const pages: string[] = [];
    let lines: string[] = [];
    await runMenu({
      pool, reader: { staff: "s1", ...(runtime.account === undefined ? {} : { account: runtime.account }) },
      retentionDays: 30, adultsOnly: false, invitationRequired: true,
      ...runtime, act: { ...decisionsOn(pool, "s1"), ...act }, terminal: {
        width: () => 80,
        print: (printed) => { lines.push(...printed); },
        clear: () => { pages.push(lines.join("\n")); lines = []; },
        ask: async (prompt) => {
          const word = words.shift();
          if (word === undefined) throw new Error(`Unexpected question: ${prompt}`);
          return typeof word === "string" ? word : await word(prompt);
        },
      },
    });
    expect(words).toHaveLength(0);
    return [...pages, lines.join("\n")];
  }

  it.each(["closed", "active", "unreadable"] as const)(
    "780: lost closing reply keeps no-code fact once on every page (%s)", async (standing) => {
      const a = await t.account();
      let offline = false;
      let stateReadFailed = false;
      const pool = {
        connect: async () => {
          if (offline) throw new Error("offline");
          if (standing === "unreadable" && stateReadFailed) throw new Error("state unreadable");
          const client = await t.pool.connect();
          const query = client.query.bind(client);
          let wrote = false;
          return Object.create(client, {
            release: { value: client.release.bind(client) },
            query: { writable: true, value: async (q: string | { text: string }, args?: unknown[]) => {
              const result = await query(q, args);
              const sql = typeof q === "string" ? q : q.text;
              if (sql.includes("INSERT INTO account_erasures")) wrote = true;
              if (wrote && sql === "COMMIT") {
                if (standing === "unreadable") stateReadFailed = true;
                throw new Error("reply lost");
              }
              return result;
            } },
          });
        },
      } as unknown as Pool;
      const out = await play(
        ["4", a.handle, "close", () => { offline = true; return Promise.resolve("2"); }, "1", "", "", "q"],
        pool,
        standing === "active"
          ? { closeAccount: async () => ({ answer: "unsure" }) }
          : {},
      );
      const after = pagesOf(out).filter((page) => page.includes("q leave")).slice(1);
      expect(after.length).toBeGreaterThanOrEqual(4);
      for (const page of after) {
        expect(count(page, "It is not known whether it was closed.")).toBe(1);
        expect(page.match(/no code was made\./gi) ?? []).toHaveLength(1);
        expect(count(page, "Look again in a minute.")).toBe(1);
        expect(count(page, "Look the handle up again in Somebody lost their phone.")).toBe(1);
      }
      // Standing observation must disappear after Enter.
      expect(after.at(-1)).not.toMatch(/the person (is|was) (closed|active)/i);
    },
  );

  it.each(["living", "barred"] as const)(
    "781: after close and refused code (%s), each sentence appears once on the first page", async (mode) => {
      const app = appFor(true);
      try {
        const a = await t.account();
        const s1 = decisionsOn(t.pool, "s1");
        const s2 = decisionsOn(t.pool, "s2");
        const out = await play(["4", a.handle, "close", "", "", "q"], t.pool, {
          invite: async (...args) => {
            const made = await s2.invite(a.id, 14);
            if (made.answer !== "done") throw new Error(`invite failed: ${made.answer}`);
            const joined = await app.inject({
              method: "POST", url: "/v1/accounts",
              headers: { [INVITATION_HEADER]: made.code },
              payload: { installId: randomUUID(), handle: "newname1", clientVersion: "1.0.0",
                acceptedTermsVersion: "2026-12-16", declaredAdult: true },
            });
            expect(joined.statusCode).toBe(201);
            const b = RegisterResponse.parse(joined.json());
            if (mode === "barred") expect((await s2.ban(b.accountId, "rules")).answer).toBe("done");
            const res = await s1.invite(...args);
            expect(res.answer).toBe(mode === "barred" ? "barred" : "still_living");
            return res;
          },
        });
        const menus = pagesOf(out).filter((page) => page.includes("q leave")).slice(1);
        expect(menus).toHaveLength(3);
        expect(menus.map((page) => count(page, "No code was made."))).toEqual([1, 1, 1]);
        expect(menus.map((page) => count(page, "The old account is closed."))).toEqual([1, 1, 1]);
        if (mode === "barred") {
          expect(menus[0]).toContain("suspended or banned");
          expect(menus[1]).not.toContain("suspended or banned");
          expect(menus[2]).not.toContain("suspended or banned");
        }
      } finally {
        await app.close();
      }
    },
  );

  it("761: after a lift that was done, choosing one's own line says each sentence once", async () => {
    const me = await t.account();
    const other = await t.account();
    await decisionsOn(t.pool, "s2").ban(me.id, "rules");
    await decisionsOn(t.pool, "s2").ban(other.id, "rules");
    const rows = await t.sql("SELECT id FROM accounts WHERE status = 'banned' ORDER BY lower(handle), id");
    const otherIdx = String(rows.findIndex((row) => row.id === other.id) + 1);
    const meIdx = String(rows.findIndex((row) => row.id === me.id) + 1);
    const out = await play(["2", otherIdx, "lift", meIdx, "", "", "b", "", "q"], t.pool, {}, { account: me.id });
    for (const page of pagesOf(out)) {
      const noticeLines = page.split("\n").filter((line) => line.startsWith("That is") || line.startsWith("No decision"));
      expect(noticeLines.length).toBeLessThanOrEqual(1);
    }
  });

  it("435: bio changed between refusal and first report redraw does not contradict Bio now: none.", async () => {
    const app = appFor(false);
    try {
      const people = callPeople(app, t.pool);
      const a = await people.person();
      const b = await people.person();
      await t.report({ id: a.accountId, handle: a.handle }, { id: b.accountId, handle: b.handle });
      const put = async (bio: string) => {
        expect((await people.send("PUT", "/v1/me/profile", b, { languages: ["en"], interests: ["music"], bio })).statusCode).toBe(200);
      };
      await put("Initial text");
      let n = 0;
      let editing = false;
      const pool = {
        connect: async () => {
          if (editing && ++n === 2) {
            expect((await decisionsOn(t.pool, "s2").emptyBio(b.accountId, "Changed text")).answer).toBe("done");
          }
          return t.pool.connect();
        },
      } as unknown as Pool;
      const out = await play(["1", "1", async () => {
        await put("Changed text");
        editing = true;
        return "e";
      }, "", "b", "b", "q"], pool);
      const screen = out.find((page) => page.includes("Bio now: none.") && page.includes("It changed meanwhile."));
      expect(screen).toBeDefined();
      expect(screen).not.toContain("Now the bio has other text.");
    } finally {
      await app.close();
    }
  });

  it("760: a person's standing beside a fresh report page does not contradict Now: active", async () => {
    const a = await t.account();
    const b = await t.account();
    await t.report(a, b);
    let n = -1;
    const pool = {
      connect: async () => {
        if (n >= 0 && ++n === 3) await decisionsOn(t.pool, "s3").lift(b.id);
        return t.pool.connect();
      },
    } as unknown as Pool;
    const out = await play(["1", "1", "s", "1", async () => {
      expect((await decisionsOn(t.pool, "s2").suspend(b.id, "spam")).answer).toBe("done");
      n = 0;
      return "suspend";
    }, "b", "b", "q"], pool);
    const page = out.filter((one) => one.includes("Now: ")).at(-1)!;
    expect(page).toContain("Now: active");
    expect(page).not.toContain("Now the person is suspended");
  });

  it.each(["fail once", "unsure"] as const)(
    "785: decision stays beside could not be shown across Enters (%s)", async (mode) => {
      const a = await t.account();
      const b = await t.account();
      const id = await t.report(a, b);
      let failures = 0;
      const pool = {
        connect: async () => {
          if (failures > 0) {
            failures--;
            throw new Error("offline");
          }
          return t.pool.connect();
        },
      } as unknown as Pool;
      const real = decisionsOn(t.pool, "s1");
      const out = await play(["1", "1", "p", "preserve", "", "", "b", "q"], pool, {
        preserve: async (...args) => {
          const answer = await real.preserve(...args);
          expect(answer.answer).toBe("done");
          failures = mode === "unsure" ? 2 : 1;
          return mode === "unsure" ? { answer: "unsure" } : answer;
        },
      });
      const listScreens = pagesOf(out).filter((page) => page.includes("Open reports:")).slice(1);
      expect(listScreens).toHaveLength(3);
      const needle = mode === "unsure" ? "It is not known whether" : "Done.";
      expect(listScreens.map((page) => [count(page, needle), count(page, "Only the report could not be shown.")]))
        .toEqual([[1, 1], [1, 1], [1, 1]]);
      expect((await t.lines()).filter((line) => line.action === "open_report" && line.report_id === id)).toHaveLength(1);
    },
  );

  it("782: after declining another report, the screen identifies the original report by text", async () => {
    const a = await t.account();
    const b = await t.account();
    await t.report(a, b, { text: "FirstReportMarker" });
    await t.report(a, b, { text: "SecondReportMarker" });
    const out = await play(["1", "1", "yes", "m", "no", "", "b", "b", "q"], t.pool, {}, { account: a.id });
    const afterDecline = pagesOf(out).filter((page) => page.includes("Not read."));
    expect(afterDecline).toHaveLength(2);
    for (const screen of afterDecline) {
      expect(screen).toContain("FirstReportMarker");
      expect(screen).not.toContain("SecondReportMarker");
    }
  });

  it("lostRetry and openOnEnter: Enter keeps retry guidance on unsure and logs no extra open_report", async () => {
    const a = await t.account();
    const b = await t.account();
    const id = await t.report(a, b);
    const out = await play(["1", "1", "p", "preserve", "", "", "b", "b", "q"], t.pool, {
      preserve: async () => ({ answer: "unsure" }),
    });
    const reportScreens = pagesOf(out).filter((page) => page.includes("Now:"));
    expect(reportScreens).toHaveLength(4);
    for (const screen of reportScreens.slice(1)) {
      expect(screen).toContain("It is not known whether it was done.");
      expect(screen).toContain("Look again in a minute.");
    }
    expect((await t.lines()).filter((line) => line.action === "open_report" && line.report_id === id)).toHaveLength(1);
  });

  it("768 (a): close_account appears in Earlier decisions on a report", async () => {
    const a = await t.account();
    const b = await t.account();
    await t.report(a, b);
    expect((await decisionsOn(t.pool, "s2").closeAccount(b.id)).answer).toBe("done");
    const out = await play(["1", "1", "b", "b", "q"]);
    const screen = out.find((page) => page.includes("Earlier decisions:"));
    expect(screen).toBeDefined();
    const section = screen!.slice(screen!.indexOf("Earlier decisions:"), screen!.indexOf("Reporter:"));
    expect(section).toContain("close");
  });

  it("768 (b): a refused or failed invitation code before writing is not told as not known", async () => {
    const a = await t.account();
    expect((await decisionsOn(t.pool, "s1").invite(a.id, 14)).answer).toBe("still_living");
    const offline = { connect: async () => { throw new Error("before write"); } } as unknown as Pool;
    const failed = await decisionsOn(offline, "s1").invite("nobody", 14);
    expect(failed.answer).toBe("not_stored");
    expect(failed.answer).not.toBe("unsure");
    const out = await play(["3", "no", "new", "", "q"], t.pool, {
      invite: async () => decisionsOn(offline, "s1").invite("nobody", 14),
    });
    const joined = out.join("\n");
    expect(joined).toContain("No code was made.");
    expect(joined).not.toContain("not known");
  });
});
