// Round 3 review of T-051 H4a (1086, 1073). From projects/yaarian: npx --no-install tsx ../../data/h4a-review3/overlap3.test.ts
// The addresses are made by the script's own lines, read from the file, many times.
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { inspect } from "node:util";

import { findMarks } from "../../projects/yaarian/scripts/server-logs-search.js";

const source = readFileSync("scripts/try-server-logs.ts", "utf8");
const made = /= (\["192[\s\S]*?\)) as \[string, string, string\];/.exec(source)![1]!;
const addresses = new Function("randomInt", `return ${made};`) as (random: typeof randomInt) => string[];
const written = (value: string): Record<string, string> => ({
  raw: value, base64: Buffer.from(value).toString("base64"), json: JSON.stringify(Buffer.from(value)),
  hex: Buffer.from(value).toString("hex"), spaced: inspect(Buffer.from(value)), list: [...Buffer.from(value)].join(", "),
});

test("each address is found as its own kind only", () => {
  for (let round = 0; round < 300; round += 1) {
    const marks = addresses(randomInt).map((value, index) => ({ kind: String(index), value }));
    assert.equal(marks.length, 3);
    for (const { kind, value } of marks) for (const [form, text] of Object.entries(written(value))) {
      assert.deepEqual(findMarks(marks, [{ container: "backend", text: `x ${text} y` }]).map((one) => one.kind), [kind], `${value} ${form}`);
    }
  }
});

test("the forms with spaces are not found by chance", () => {
  const letters = (length: number): string => Array.from({ length }, () => String.fromCharCode(97 + randomInt(26))).join("");
  const bytes = (): Buffer => Buffer.from(Array.from({ length: 50 }, () => randomInt(256)));
  const words = (): Buffer => Buffer.from(letters(50));
  const text = Array.from({ length: 3_000 }, () => [inspect(bytes()), inspect(words()), [...bytes()].join(", "), [...words()].join(", "),
    `127.0.0.1 ${randomInt(1e9)} ${randomUUID()}`].join(" ")).join("\n");
  const marks = Array.from({ length: 500 }, (_, index) => ({ kind: String(index % 5), value: [`zq${letters(10)}`, `mktext${letters(12)}`,
    `127.77.${randomInt(1, 255)}.${randomInt(1, 255)}`, randomUUID(), addresses(randomInt)[index % 3]!][index % 5]! }));
  assert.deepEqual(findMarks(marks, [{ container: "backend", text }]), []);
});
