import { randomUUID } from "node:crypto";
import { INVITATION_HEADER, RegisterResponse } from "@yaarian/shared";
import type { Pool } from "pg";
import { describe, expect, it } from "vitest";

import { buildApp } from "../app.js";
import { readConfig } from "../config.js";
import { idleMedia } from "../pair-lock-harness.js";
import { skipDbTests } from "../test-db.js";
import { decisionsOn, type Decisions } from "./decisions.js";
import { runMenu, type Session } from "./menu.js";
import { readFixtures } from "./test-read-fixtures.js";

type Word = string | ((prompt: string) => Promise<string>);
const count = (text: string, needle: string) => text.split(needle).length - 1;
const pagesOf = (out: string[]) => out.filter(Boolean);

describe.skipIf(skipDbTests)("Staff command K3o reproductions", { timeout: 60_000 }, () => {
  const t = readFixtures();
  const appFor = (required: boolean) => buildApp({
    config: readConfig({ ...process.env, DATABASE_URL: t.url, INVITATION_REQUIRED: String(required) }),
    pool: t.pool, redisPrefix: randomUUID(), media: idleMedia,
  });

  async function play(words: Word[], pool = t.pool, act: Partial<Decisions> = {},
    runtime: Pick<Session, "onDecision" | "isInterrupted"> = {}) {
    const pages: string[] = [];
    let lines: string[] = [];
    await runMenu({
      pool, reader: { staff: "s1" }, retentionDays: 30, adultsOnly: false, invitationRequired: true,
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

  it("790: lost closing reply followed by lookup prints each notice sentence once per screen", async () => {
    const a = await t.account();
    let lost = false;
    const pool = {
      connect: async () => {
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
              lost = true;
              throw new Error("reply lost");
            }
            return result;
          } },
        });
      },
    } as unknown as Pool;
    const out = await play(["4", a.handle, "close", "4", a.handle, "cancel", "q"], pool);
    expect(lost).toBe(true);
    expect((await t.sql("SELECT status FROM accounts WHERE id = $1", [a.id]))[0]!.status).toBe("closed");
    expect((await t.lines()).filter((row) => row.action === "invite")).toHaveLength(0);
    const screen = pagesOf(out).find((page) => page.includes("Make a linked invitation code for it."));
    expect(screen).toBeDefined();
    expect(count(screen!, "It is not known whether it was closed.")).toBe(1);
    expect(screen!.match(/no code was made\./gi) ?? []).toHaveLength(1);
    expect(count(screen!, "Look the handle up again in Somebody lost their phone.")).toBe(1);
  });

  it("790: plain code receipt followed by lost-phone lookup prints once per screen", async () => {
    const a = await t.account();
    const out = await play(["3", "no", "new", "", "4", a.handle, "cancel", "q"]);
    const screen = pagesOf(out).find((page) => page.includes("Close this account because the person lost their phone."));
    expect(screen).toBeDefined();
    expect(count(screen!, "A code was made.")).toBe(1);
  });

  it("450: successor registered before first redraw never says the person no longer has an account", async () => {
    const app = appFor(true);
    try {
      const a = await t.account();
      const b = await t.account();
      const s2 = decisionsOn(t.pool, "s2");
      await t.sql("UPDATE accounts SET bio = 'Initial text' WHERE id = $1", [b.id]);
      await t.report(a, b);
      let n = -1;
      let joined = false;
      const pool = {
        connect: async () => {
          if (n >= 0 && ++n === 2) {
            const made = await s2.invite(b.id, 14);
            if (made.answer !== "done") throw new Error(`invite failed: ${made.answer}`);
            const res = await app.inject({
              method: "POST", url: "/v1/accounts",
              headers: { [INVITATION_HEADER]: made.code },
              payload: { installId: randomUUID(), handle: "successor1", clientVersion: "1.0.0",
                acceptedTermsVersion: "2026-12-16", declaredAdult: true },
            });
            expect(res.statusCode).toBe(201);
            const successor = RegisterResponse.parse(res.json());
            const status = (await t.sql("SELECT status FROM accounts WHERE id = $1", [successor.accountId]))[0]!.status;
            joined = status === "active";
          }
          return t.pool.connect();
        },
      } as unknown as Pool;
      const out = await play(["1", "1", async () => {
        expect((await s2.closeAccount(b.id)).answer).toBe("done");
        n = 0;
        return "e";
      }, "b", "b", "q"], pool);
      expect(joined).toBe(true);
      const screen = pagesOf(out).filter((page) => page.includes("Now: active")).at(-1);
      expect(screen).toBeDefined();
      expect(screen).toContain("This person has a newer account.");
      expect(screen).not.toContain("The person no longer has an account.");
    } finally {
      await app.close();
    }
  });

  it("792: failed state read after unsure preserve is described in the past tense", async () => {
    const a = await t.account();
    const b = await t.account();
    await t.report(a, b);
    let once = false;
    const pool = {
      connect: async () => {
        if (once) {
          once = false;
          throw new Error("offline");
        }
        return t.pool.connect();
      },
    } as unknown as Pool;
    const out = await play(["1", "1", "p", "preserve", "b", "b", "q"], pool, {
      preserve: async (id) => {
        expect((await decisionsOn(t.pool, "s1").preserve(id)).answer).toBe("done");
        once = true;
        return { answer: "unsure" };
      },
    });
    const screen = pagesOf(out).find((page) => page.includes(", preserved"));
    expect(screen).toBeDefined();
    expect(screen).not.toContain("What is true now cannot be read.");
    expect(count(screen!, "What was true then could not be read. Look again before doing anything.")).toBe(1);
  });

  // Red only with the planted fault old768b (wrote = true before createInvitation in codes.ts).
  it("791: invitation rejected by database CHECK on first INSERT says No code was made., never not known", async () => {
    await t.sql("ALTER TABLE invitations ADD CONSTRAINT reject_test CHECK (false)");
    try {
      const out = (await play(["3", "no", "new", "", "q"])).join("\n");
      expect(await t.sql("SELECT count(*)::int AS n FROM invitations")).toEqual([{ n: 0 }]);
      expect((await t.lines()).filter((row) => row.action === "invite")).toHaveLength(0);
      expect(out).not.toContain("not known");
      expect(out).toContain("No code was made.");
    } finally {
      await t.sql("ALTER TABLE invitations DROP CONSTRAINT reject_test");
    }
  });
});
