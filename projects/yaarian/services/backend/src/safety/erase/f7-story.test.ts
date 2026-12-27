import { expect, it } from "vitest";

import { skipDbTests } from "../../test-db.js";
import { accepted, agedView, chatText, empty, ends, missing, suspended, wire, withStory, type PairSide } from "./test-f7-story.js";

const orientations = ends.flatMap((reason) => {
  // Either block ends the pair through the same removed_at column, with both viewers checked below.
  const sides: PairSide[] = reason === "L blocks" || reason === "D blocks" ? ["account_a"] : ["account_a", "account_b"];
  return sides.map((dSide) => ({ reason, dSide }));
});

it.skipIf(skipDbTests).each(orientations)("F7 case 1: $reason with D at $dSide at 47, 49 and 73 hours", async ({ reason, dSide }) => {
  await withStory(async ({ pair, round, staff }) => {
    const chat = await pair({ dSide });
    const before = await chat.rows();
    expect(before).toEqual({ erased: false, opener: [chat.l.accountId, "ask_song", null, null],
      texts: ["Can I ask a question?", chatText] });
    const fromD = await chat.view(chat.d);
    await chat.end(reason);
    for (const [hours, step] of [[47, 47], [49, 2], [73, 24]] as const) {
      await chat.ageBy(reason, step);
      const warnings = await round();
      expect(warnings).not.toContain("erase_failed");
      const reportAnswer = hours < 48 ? accepted : missing;
      expect([...await chat.view(), wire(await chat.report("chat")), wire(await chat.report("call"))],
        `${hours} hours after ${reason}`).toEqual([missing, empty, reportAnswer, reportAnswer]);
      if (reason === "L blocks" || reason === "D blocks") {
        expect([...await chat.view(chat.d), wire(await chat.report("chat", chat.d, chat.l)),
          wire(await chat.report("call", chat.d, chat.l))]).toEqual([missing, empty, reportAnswer, reportAnswer]);
      }
      if (reason === "D is suspended") {
        expect(await chat.view(chat.d)).toEqual([suspended, suspended]);
      }
      if (hours === 47 || reason === "D is suspended") expect(await chat.rows()).toEqual(before);
      if (hours === 73 && reason !== "D is suspended") {
        expect(await chat.rows()).toEqual({ erased: true, opener: [null, null, null, null], texts: [] });
      }
    }
    if (reason === "D is suspended") {
      expect(await staff.lift(chat.d.accountId)).toEqual({ answer: "done" });
      expect(await chat.view(chat.d)).toEqual(agedView(fromD, 73));
    }
  });
});

it.skipIf(skipDbTests)("F7 case 2: lift restores everything, a second suspension starts fresh, and only deletion erases", async () => {
  await withStory(async ({ pair, round, staff, send }) => {
    const chat = await pair();
    const open = await chat.view();
    const stored = await chat.rows();
    const reporting = async (expected: (string | number)[]) => {
      expect(wire(await chat.report("chat"))).toEqual(expected);
      expect(wire(await chat.report("call"))).toEqual(expected);
    };
    await chat.end("D is suspended");
    await chat.ageBy("D is suspended", 96);
    await round();
    await reporting(missing);
    expect(await chat.rows()).toEqual(stored);
    expect(await staff.lift(chat.d.accountId)).toEqual({ answer: "done" });
    expect(await chat.view()).toEqual(agedView(open, 96));
    await reporting(accepted);
    await chat.end("D is suspended");
    await reporting(accepted); // Old barred_at would still refuse both reports.
    await chat.ageBy("D is suspended", 47);
    await round();
    await reporting(accepted);
    await chat.ageBy("D is suspended", 2);
    await round();
    await reporting(missing);
    expect((await send("DELETE", "/v1/account", chat.d)).statusCode).toBe(200);
    await chat.ageBy("D deletes while suspended", 47);
    await round();
    expect(await chat.rows()).toEqual(stored);
    await chat.ageBy("D deletes while suspended", 2);
    await round();
    expect(await chat.rows()).toMatchObject({ erased: true, texts: [] });
    const banned = await pair();
    await banned.end("D is suspended");
    await banned.ageBy("D is suspended", 96);
    expect(await staff.ban(banned.d.accountId, "rules")).toEqual({ answer: "done" });
    await round();
    expect(wire(await banned.report("chat"))).toEqual(missing);
    expect(wire(await banned.report("call"))).toEqual(missing);
    expect(await banned.rows()).toMatchObject({ erased: false, texts: ["Can I ask a question?", chatText] });
  });
});

it.skipIf(skipDbTests)("F7 case 3: a block outlasts a suspension and starts its own report window", async () => {
  await withStory(async ({ pair, round, staff }) => {
    const chat = await pair();
    await chat.end("D is suspended");
    await chat.ageBy("D is suspended", 96);
    await round();
    await chat.end("L blocks");
    expect(wire(await chat.report("chat"))).toEqual(missing);
    expect(await staff.lift(chat.d.accountId)).toEqual({ answer: "done" });
    await chat.ageBy("L blocks", 47);
    await round();
    expect(await chat.view()).toEqual([missing, empty]);
    expect(wire(await chat.report("chat"))).toEqual(accepted);
    expect(wire(await chat.report("call"))).toEqual(accepted);
    await chat.ageBy("L blocks", 2);
    await round();
    expect(await chat.view()).toEqual([missing, empty]);
    expect(wire(await chat.report("chat"))).toEqual(missing);
    expect(wire(await chat.report("call"))).toEqual(missing);
    expect(await chat.rows()).toMatchObject({ erased: true, texts: [] });
    expect(await chat.view(chat.d)).toEqual([missing, empty]);
  });
});

it.skipIf(skipDbTests)("F7 case 9: two rounds preserve an unrelated chat byte for byte", async () => {
  await withStory(async ({ pair, round, send, pool }) => {
    const due = await pair();
    const open = await pair({ existing: due.l });
    const snapshot = async () => ({
      wire: wire(await send("GET", open.messages, open.l)),
      rows: (await pool.query("SELECT row_to_json(m)::text AS row FROM messages m WHERE friendship_id = $1 ORDER BY id",
        [open.id])).rows,
      friendship: (await pool.query("SELECT row_to_json(f)::text AS row FROM friendships f WHERE id = $1", [open.id])).rows,
    });
    const before = await snapshot();
    expect(before.rows).toHaveLength(2);
    await due.end("D deletes");
    await due.ageBy("D deletes", 73);
    const warnings = await Promise.all([round(), round()]);
    expect(warnings.flat()).not.toContain("erase_failed");
    expect(await due.rows()).toMatchObject({ erased: true, texts: [] });
    expect(await snapshot()).toEqual(before);
  });
});

it.skipIf(skipDbTests)("F7 case 10: off moves the line without erasing messages or opener", async () => {
  await withStory(async ({ pair, round, pool }) => {
    const chat = await pair();
    const stored = await chat.rows();
    await chat.end("L blocks");
    await chat.ageBy("L blocks", 49);
    await pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '50 hours'");
    expect(wire(await chat.report("chat"))).toEqual(accepted);
    expect(wire(await chat.report("call"))).toEqual(accepted);
    expect(await round("off")).toEqual([]);
    expect(wire(await chat.report("chat"))).toEqual(missing);
    expect(wire(await chat.report("call"))).toEqual(missing);
    expect(await chat.rows()).toEqual(stored);
    await round();
    expect(await chat.rows()).toMatchObject({ erased: true, texts: [] });
  });
});
