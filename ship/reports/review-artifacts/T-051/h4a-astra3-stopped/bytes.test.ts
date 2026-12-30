// Round 2 review of T-051 H4a: bytes with a space between them, as Node's console.log shows a Buffer or an array.
// Run from projects/yaarian: npx --no-install tsx ../../data/h4a-review2/bytes.test.ts
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { test } from "node:test";
import { inspect } from "node:util";

import { findMarks } from "../../projects/yaarian/scripts/server-logs-search.js";

const installId = randomUUID();
const body = Buffer.from(JSON.stringify({ installId, clientVersion: "1.0.0" }));
const found = (value: string, text: string): number =>
  findMarks([{ kind: "k", value }], [{ container: "backend", text }]).length;

test("the 50 bytes that console.log shows of a sign-up hold the whole install id", () => {
  const shown = Buffer.from(/<Buffer ([0-9a-f ]+)/.exec(inspect(body))![1]!.replaceAll(" ", ""), "hex").toString();
  assert.ok(shown.includes(installId));
});
test("hex with spaces, as console.log shows a Buffer, is found", () => {
  assert.equal(found(installId, inspect(body)), 1);
});
test("a list of bytes with a space after each comma is found", () => {
  assert.equal(found(installId, [...body].join(", ")), 1);
});

// Red by chance? 500 marks of the lengths the proof uses, against 2000 lines of ids, hex, base64 and lists of bytes.
test("no new form is found by chance", () => {
  const letters = (length: number): string => Array.from({ length }, () => String.fromCharCode(97 + randomInt(26))).join("");
  const bytes = (length: number): Buffer => Buffer.from(Array.from({ length }, () => randomInt(256)));
  const text = Array.from({ length: 2_000 }, (_, index) => [randomUUID(), bytes(60).toString("hex"),
    bytes(60).toString("base64"), [...bytes(60)].join(","), `127.0.0.1:${index} 203.0.113.0 1.0.0`].join(" ")).join("\n");
  const marks = Array.from({ length: 500 }, (_, index) => ({ kind: String(index % 5), value: [`zq${letters(10)}`,
    `mktext${letters(12)}`, `127.77.${randomInt(1, 255)}.${randomInt(1, 255)}`, randomUUID(), letters(16)][index % 5]! }));
  assert.deepEqual(findMarks(marks, [{ container: "backend", text }]), []);
});
