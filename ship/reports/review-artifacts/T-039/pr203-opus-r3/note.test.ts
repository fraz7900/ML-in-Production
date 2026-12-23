// 802 and a sample of rounds 1 and 2, on the head's own files.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

import { CleanupStack, dropIsolatedDatabase, readRunNote, writeRunNote, type RunNote } from "../../projects/yaarian/scripts/phone-test-cleanup.js";

const scratch = mkdtempSync(join(dirname(fileURLToPath(import.meta.url)), "note-"));
const DB = "yaarian_e2e_0123456789abcdef01234567";
const p = { pid: 1, startTime: "5", port: 0 };
const good: RunNote = { version: 1, startedAt: "x", database: DB, backend: p, metro: p, reversePorts: [1, 65535], stopped: false, livekitStarted: true };

it("old note stays byte for byte, no temp file, for every refused note", () => {
  const path = join(scratch, "note.json");
  writeRunNote(path, good);
  const before = readFileSync(path, "utf8");
  const inode = statSync(path).ino;
  const bad: unknown[] = [
    null, undefined, [], "x", {}, { ...good, version: 2 }, { ...good, startedAt: "" }, { ...good, startedAt: undefined },
    { ...good, stopped: null }, { ...good, livekitStarted: 1 }, { ...good, database: "yaarian_prod" }, { ...good, database: `${DB}\n` }, { ...good, database: null },
    ...[{ ...p, startTime: "" }, { ...p, startTime: null }, { ...p, pid: 0 }, { ...p, pid: NaN }, { ...p, pid: 1.5 }, { ...p, port: -1 }, { ...p, port: Infinity }, null]
      .flatMap((r) => [{ ...good, backend: r }, { ...good, metro: r }]),
    ...[[0], [65536], [NaN], [undefined], ["1"], null, {}].map((r) => ({ ...good, reversePorts: r })),
  ];
  for (const b of bad) {
    assert.throws(() => writeRunNote(path, b as RunNote), /invalid run note/, JSON.stringify(b));
    assert.equal(readFileSync(path, "utf8"), before);
  }
  assert.equal(statSync(path).ino, inode);
  assert.deepEqual(readdirSync(scratch), ["note.json"]);
  console.log("refused:", bad.length);
});

it("accepted notes can be read again", () => {
  const path = join(scratch, "ok.json");
  const notes: RunNote[] = [good, { version: 1, startedAt: "x" }, { version: 1, startedAt: "x", database: undefined, backend: undefined }, { ...good, reversePorts: [] }];
  for (const n of notes) { writeRunNote(path, n); assert.equal(readRunNote(path).status, "ok"); }
});

it("RED if open: a list with a hole is accepted but cannot be read", () => {
  const path = join(scratch, "hole.json");
  const ports = [1, 2, 3];
  delete ports[1];
  let refused = false;
  try { writeRunNote(path, { ...good, reversePorts: ports }); } catch { refused = true; }
  assert.ok(refused || readRunNote(path).status === "ok", JSON.stringify(readRunNote(path)));
});

it("stack: hang, late add from a step that ran out of time, second call after the end", async () => {
  const stack = new CleanupStack();
  const order: string[] = [];
  stack.push("a", async () => { order.push("a"); await new Promise((r) => setTimeout(r, 80)); }, "ca");
  stack.push("slow", async () => {
    await new Promise((r) => setTimeout(r, 60));
    stack.push("late", async () => { order.push("late"); }, "cl");
  }, "cs", 20);
  const left = await stack.runAll();
  assert.deepEqual(order, ["a", "late"]);
  assert.deepEqual(left, [{ label: "slow", command: "cs" }]);
  assert.deepEqual(await stack.runAll(), left);
  assert.throws(() => stack.push("x", async () => {}, "cx"));
});

it("foreign names are refused before any connection", async () => {
  let opened = 0;
  for (const n of ["postgres", "yaarian", `${DB}"; DROP DATABASE x; --`, `${DB}\n`, DB.toUpperCase(), "", undefined, [DB]]) {
    await assert.rejects(dropIsolatedDatabase(n as string, () => { opened += 1; throw new Error("opened"); }), /unexpected name/);
  }
  assert.equal(opened, 0);
});
