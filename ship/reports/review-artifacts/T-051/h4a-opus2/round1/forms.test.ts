// Review of T-051 H4a: which forms of a marked value the search does not find.
// Run from projects/yaarian: npx --no-install tsx ../../data/h4a-review/forms.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { inspect } from "node:util";

import { findMarks } from "../../../projects/yaarian/scripts/server-logs-search.js";

const VALUE = "mktextabcdefghijkl";
const found = (value: string, text: string): number =>
  findMarks([{ kind: "k", value }], [{ container: "backend", text }]).length;

const body = Buffer.from(JSON.stringify({ text: VALUE }));
const FORMS: Record<string, [string, string]> = {
  "a Buffer in a JSON logger": [VALUE, JSON.stringify({ body })],
  "a Buffer in console.log": [VALUE, inspect(body)],
  "hex, as Postgres prints bytea": [VALUE, `\\x${body.toString("hex")}`],
  "cut to the first 12 letters": [VALUE, VALUE.slice(0, 12)],
  "a key cut to 20 of its letters": ["yr1_abcdefghijklmnopqrstuvwxyzabcdefghijklmn", "key=yr1_abcdefghijklmnop..."],
  "one address of the Forwarded header": ["for=203.0.113.7;by=203.0.113.9", '{"client":"203.0.113.7"}'],
  "split over two lines": [VALUE, `${VALUE.slice(0, 9)}\n${VALUE.slice(9)}`],
  "percent-encoded letters": [VALUE, [...VALUE].map((one) => `%${one.charCodeAt(0).toString(16)}`).join("")],
};
for (const [name, [value, text]] of Object.entries(FORMS)) {
  test(name, () => { assert.equal(found(value, text), 1); });
}
