// Round 2: what the repair could have broken. m with every mix of its two reads, the kept decision, seen, the advice.
import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { readFixtures } from "@src/staff/test-read-fixtures.js";

import { count, notice, play, say, tapped, type Input } from "./kit.js";

const MADE = "A code was made.";
const GONE = "Your account is gone. Nothing could be read. Start the command again.";
const UNREAD = "It could not be read. Nothing is shown.";
const NO_OTHER = "No other open report.";
const UNSURE = "It is not known whether it was done.";
const unsure = { preserve: async () => ({ answer: "unsure" as const }) };
const code = ["3", "no", "new", ""];

describe("K3s2 delta", () => {
  const t = readFixtures();
  const textOf = (page: string) => /Text \d/.exec(page)?.[0] ?? "-";
  const log = async () => (await t.lines()).filter((row) => row.report_id);
  async function pair(n: number) {
    const [by, about] = [await t.account(), await t.account()];
    const ids: string[] = [];
    for (let i = 0; i < n; i++) ids.push(await t.report(by, about, { created_at: new Date(Date.now() - 60_000 * (n - i)), text: `Text ${i}` }));
    return { by, about, ids };
  }
  const shut = (id: string) => t.sql("UPDATE reports SET opened_at = now(), closed_at = now(), closed_by = 's2', outcome = 'no_breach', note = 'x' WHERE id = $1", [id]);
  const drop = (id: string) => t.sql("DELETE FROM reports WHERE id = $1", [id]);

  // m on report 0. First read / second read end as told; the reports change before m, or between the two reads.
  const ends = ["ok", "error", "busy"];
  const before = ["nothing", "sibling closed", "sibling deleted", "both closed", "own closed", "own deleted", "all deleted"];
  const between = ["nothing", "one arrives", "own deleted"];
  const mixes = ends.flatMap((one) => ends.flatMap((two) => before.flatMap((b) => between.map((w) => [one, two, b, w] as const))));
  it("m: every mix of the two reads", async () => {
    const table: Record<string, number> = {};
    for (const [one, two, b, w] of mixes) {
      const name = `${one}/${two}, ${b}, then ${w}`;
      const { by, about, ids } = await pair(2);
      let armed = false;
      let reads = 0;
      const pool = { connect: async () => {
        if (armed) {
          reads++;
          if (reads === 2) {
            if (w === "one arrives") ids.push(await t.report(by, about, { text: "Text 2" }));
            if (w === "own deleted") await drop(ids[0]!);
          }
          const end = reads === 1 ? one : reads === 2 ? two : "ok";
          if (end === "error") throw new Error("Read failed");
          if (end === "busy") throw Object.assign(new (await import("@src/http.js")).HttpError(503, "internal"));
        }
        return t.pool.connect();
      } } as unknown as typeof t.pool;
      const inputs: Input[] = ["1", "2", async () => {
        if (b.startsWith("sibling")) await (b.endsWith("closed") ? shut : drop)(ids[1]!);
        if (b === "both closed") for (const id of ids) await shut(id);
        if (b === "own closed") await shut(ids[0]!);
        if (b === "own deleted" || b === "all deleted") await drop(ids[0]!);
        if (b === "all deleted") await drop(ids[1]!);
        armed = true;
        return "m";
      }];
      // The list is newest first or oldest first: find the line of report 0 by trying.
      const start = (await t.lines()).length;
      inputs[1] = "1";
      let after = "";
      inputs.push((prompt) => { armed = false; after = prompt; inputs.push(...prompt.startsWith("Number") ? ["q"] : prompt === "> " ? [] : ["b", "q"]); return prompt === "> " ? "q" : "b"; });
      const pages = await play(t, inputs, { pool });
      const landed = pages[3]!;
      const opened = (await t.lines()).slice(start).filter((row) => row.action === "open_report").map((row) => ids.indexOf(row.report_id));
      const page = textOf(landed);
      // Never both the sentence and an offer.
      expect.soft(landed.includes(NO_OTHER) && landed.includes("m more reports"), `both: ${name}`).toBe(false);
      // One line for the first; one more exactly when another report is on the screen now.
      expect.soft(opened, `opened: ${name}`).toEqual(page === "-" || page === "Text 0" ? [0] : [0, Number(page.slice(-1))]);
      // The sentence only when nobody else is open now.
      const openNow = (await t.sql("SELECT id FROM reports WHERE closed_at IS NULL AND reporter = $1 AND id <> $2", [by.id, ids[0]])).length;
      if (landed.includes(NO_OTHER)) expect.soft(openNow, `sentence: ${name}`).toBe(0);
      const kind = landed.includes(NO_OTHER) ? "stays, sentence" : page === "-" ? `out: ${notice(landed).slice(0, 1) === "[" ? landed.split("\n")[0] : notice(landed)}` : page === "Text 0" ? "stays, NO sentence" : `goes to ${page}`;
      table[`${kind} ${after.slice(0, 6)}`] = (table[`${kind} ${after.slice(0, 6)}`] ?? 0) + 1;
      if (page === "Text 0" && !landed.includes(NO_OTHER)) say("ODD", name);
      await t.sql("DELETE FROM reports");
    }
    say("m mixes", { n: mixes.length, table });
  });

  // The decision that is held.
  it("decision: never on the page of another report", async () => {
    const { ids } = await pair(2);
    const pages = await play(t, ["1", "1", "p", "preserve", "m", async () => { await shut(ids[0]!); return "m"; }, "", "b", "b", "q"], { act: unsure });
    say("decision, other page", pages.slice(4).map((p) => `${textOf(p)} ${count(p, UNSURE)}${p.includes(NO_OTHER) ? " none" : ""}`));
    expect(pages.slice(4, 8).map((p) => [textOf(p), count(p, UNSURE)])).toEqual([["Text 0", 1], ["Text 1", 0], ["Text 1", 0], ["Text 1", 0]]);
    expect(pages[6]).toContain(NO_OTHER);
  });

  it("decision: never on another page after a refusal there", async () => {
    const { by } = await pair(3);
    const pages = await play(t, ["1", "1", "yes", "p", "preserve", "m", "yes", "m", "no", "", "b", "b", "q"], { act: unsure, account: by.id });
    say("decision, refused on the other page", pages.slice(5).map((p) => `${textOf(p)} ${count(p, UNSURE)} ${count(p, "Not read.")}`));
    const onOther = pages.filter((p) => textOf(p) === "Text 1");
    expect(onOther.length).toBeGreaterThan(2);
    for (const p of onOther) expect(count(p, UNSURE)).toBe(0);
  });

  it("decision: stays through two refusals in a row, Enter between them, once each", async () => {
    const { by } = await pair(2);
    const pages = await play(t, ["1", "1", "yes", "p", "preserve", "m", "no", "m", "no", "", "m", "no", "b", "b", "q"], { act: unsure, account: by.id });
    const own = pages.filter((p) => p.includes("b back: ") && textOf(p) === "Text 0" && !p.includes("Type"));
    say("decision, refusals", own.map((p) => [count(p, UNSURE), count(p, "Not read.")]));
    expect(own.map((p) => [count(p, UNSURE), count(p, "Not read.")])).toEqual([[0, 0], [1, 0], [1, 1], [1, 1], [1, 1], [1, 1]]);
  });

  it("decision: a second one on the same page replaces the first", async () => {
    const { ids } = await pair(2);
    const pages = await play(t, ["1", "1", "p", "preserve", "p", "no", async () => { await shut(ids[1]!); return "m"; }, "", "b", "b", "q"], { act: unsure });
    const own = pages.slice(4).filter((p) => p.includes("b back: ") && textOf(p) === "Text 0" && !p.includes("Type"));
    say("decision, second", own.map((p) => [count(p, UNSURE), count(p, "Nothing was done."), count(p, NO_OTHER)]));
    expect(own.map((p) => [count(p, UNSURE), count(p, "Nothing was done."), count(p, NO_OTHER)])).toEqual([[1, 0, 0], [0, 1, 0], [0, 1, 1], [0, 1, 0]]);
  });

  it.each(["done", "unsure"] as const)("decision %s: m, but then nothing can be read (observed only)", async (how) => {
    for (const via of ["Enter", "m, second read", "m, sibling's read", "m, refused, re-read"]) {
      const { by, ids } = await pair(2);
      const { pool, plan } = tapped(t.pool);
      const asks = via.includes("refused");
      const step: Input[] = via === "Enter" ? [() => { plan.push("error"); return ""; }]
        : via === "m, second read" ? [async () => { await shut(ids[1]!); plan.push("ok", "error"); return "m"; }]
          : via === "m, sibling's read" ? [() => { plan.push("ok", "error"); return "m"; }]
            : ["m", () => { plan.push("ok", "error"); return "no"; }];
      const pages = await play(t, ["1", "1", ...asks ? ["yes"] : [], "p", "preserve", ...step, "b", "q"],
        { pool, act: { preserve: async () => ({ answer: how }) }, ...asks ? { account: by.id } : {} });
      say(`decision ${how}, ${via}`, pages.at(-2)!.split("\n")[0]);
      expect(count(pages.at(-2)!, UNREAD)).toBe(1);
      await t.sql("DELETE FROM reports");
    }
  });

  // seen: a reader who knows them is asked each time; the log tells about which report.
  it.each([2, 3, 4])("seen: a walk through %s reports with refusals", async (n) => {
    let state = 7 * n;
    const random = () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };
    const { by, ids } = await pair(n);
    const trail: [string, number][] = [];
    const current: number[] = [0];
    let steps = 0;
    const inputs: Input[] = ["1", "1", "yes"];
    const act = async (prompt: string): Promise<string> => {
      const rows = await log();
      while (trail.length < rows.length) { const row = rows[trail.length]!; trail.push([row.action, ids.indexOf(row.report_id)]); }
      if (prompt.startsWith("You know")) { inputs.push(act); return random() < 0.4 ? "yes" : "no"; }
      if (prompt === "> ") return "q";
      if (prompt.startsWith("Number") || ++steps > 60) { inputs.push(act); return "b"; }
      inputs.push(act);
      return "m";
    };
    inputs.push(act);
    await play(t, inputs, { account: by.id });
    // Nobody is asked about, or gets a second line for, the report on the screen.
    let on = trail[0]![1];
    let run = new Set<number>();
    let presses = 0;
    let longest = 0;
    const visits = new Array(n).fill(0);
    for (const [action, id] of trail.slice(1)) {
      expect.soft(id, `asked about the own page after ${presses}`).not.toBe(on);
      visits[id]++;
      run.add(id); presses++;
      if (action === "open_report") { on = id; run = new Set(); presses = 0; continue; }
      if (run.size === n - 1) { longest = Math.max(longest, presses); run = new Set(); presses = 0; }
      expect.soft(presses, "a report is not reached").toBeLessThan(2 * n);
    }
    say(`seen ${n}`, { steps: trail.length, visits, longest, current: current.length });
    expect(Math.min(...visits)).toBeGreaterThan(3);
  });

  // The advice beside a receipt: a random walk against the rule of the brief.
  it.each(Array.from({ length: 24 }, (_, i) => i + 1))("advice: a walk through the menu, %s", async (seed) => {
    let state = seed * 7919;
    const random = (k: number) => { state = (state * 1103515245 + 12345) % 2147483648; return Math.floor(state / 65536) % k; };
    const line = randomUUID();
    const reader = await t.account(line);
    await t.report(await t.account(), await t.account(), { text: "Text 0" });
    let living = true;
    const { pool, plan } = tapped(t.pool);
    const trail: string[] = [];
    const pages: string[] = [];
    let left = 70;
    let was = 0;
    let doing = "";
    let refreshed = "";
    const toggle = async () => {
      living = !living;
      if (living) await t.account(line);
      else await t.sql("UPDATE accounts SET status = 'closed', closed_at = now() WHERE line_id = $1 AND status <> 'closed'", [line]);
    };
    let shown = { gone: 0, kept: 0 };
    const inputs: Input[] = [...code];
    const act = async (prompt: string): Promise<string> => {
      const page = pages.at(-1) ?? "";
      void page;
      if (!prompt.startsWith("> ")) {
        inputs.push(act);
        if (prompt.startsWith("Did this")) return "no";
        if (prompt.startsWith("Type new")) return random(2) ? "new" : "cancel";
        if (prompt.startsWith("Type the exact")) return random(2) ? "nobody" : "";
        if (prompt.startsWith("Press Enter")) return "";
        return "b";
      }
      plan.length = 0;
      if (left-- === 0) return "q";
      inputs.push(act);
      if (random(4) === 0) await toggle();
      doing = ["", "", "", "1", "2", "3", "4"][random(7)]!;
      const end = ["ok", "ok", "error", "busy"][random(4)]!;
      if (doing !== "3" && end !== "ok") plan.push(end);
      refreshed = doing === "" ? `${end} ${living ? "living" : "gone"}` : "";
      trail.push(`${doing || "Enter"}:${end}:${living ? "living" : "gone"}`);
      return doing;
    };
    inputs.push(act);
    const screens = await play(t, inputs, { pool, account: reader.id });
    void shown; void was; void refreshed;
    const menus = screens.filter((p) => p.endsWith("> ")).slice(1);
    let enters = 0; let kept = 0; let went = 0; let beside = 0;
    for (const p of screens) { expect(count(p, GONE)).toBeLessThan(2); expect(count(p, MADE)).toBeLessThan(2); }
    for (let i = 0; i < trail.length; i++) {
      const [what, end, who] = trail[i]!.split(":");
      const [a, b] = [menus[i]!, menus[i + 1]!];
      if (what !== "Enter") continue;
      enters++;
      const want = count(a, GONE) && !(end === "ok" && who === "living") ? 1 : 0;
      if (want) kept++; else if (count(a, GONE)) went++;
      if (count(a, GONE) && count(a, MADE)) beside++;
      expect.soft(count(b, GONE), `${i} ${trail[i]} after ${notice(a)} came ${notice(b)}`).toBe(want);
      expect.soft(count(b, MADE), `${i} ${trail[i]} receipt`).toBe(count(a, MADE));
    }
    say(`advice ${seed}`, { menus: menus.length, enters, kept, went, beside });
  });

  // The advice on a page that could be read (only when the account comes back between two reads).
  it("advice: on the list and on the report, though that page was read (observed only)", async () => {
    const line = randomUUID();
    const me = await t.account(line);
    const { ids } = await pair(2);
    let reads = -1;
    const close = () => t.sql("UPDATE accounts SET status = 'closed', closed_at = now() WHERE line_id = $1 AND status <> 'closed'", [line]);
    const pool = { connect: async () => { if (reads >= 0 && ++reads === 2) await t.account(line); return t.pool.connect(); } } as unknown as typeof t.pool;
    const pages = await play(t, ["1", async () => { await close(); reads = 0; return "1"; }, "", "", "b", "q"], { pool, account: me.id });
    say("advice, list", pages.slice(2, 5).map((p) => count(p, GONE)));
    expect(ids).toHaveLength(2);
  });
});
