// Run: npx tsx scripts/server-logs-search.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { findMarks, type Mark } from "./server-logs-search.js";

const mark = (kind: string, value: string): Mark => ({ kind, value });
const logs = (...lines: string[]) => [{ container: "backend", text: lines.join("\n") }];
const VALUE = 'mk9f "q\\ü/?&=';

test("finds nothing in logs that hold no mark", () => {
  assert.deepEqual(findMarks([mark("bio", VALUE)], logs('{"route":"/v1/me/profile","status":200}', "")), []);
});

test("finds the value as it is, URL-encoded, in base64 and escaped in JSON, in any case", () => {
  const forms = {
    plain: VALUE,
    upper: VALUE.toUpperCase(),
    url: encodeURIComponent(VALUE),
    form: new URLSearchParams({ q: VALUE }).toString(),
    base64: Buffer.from(VALUE).toString("base64"),
    base64url: Buffer.from(VALUE).toString("base64url"),
    json: JSON.stringify(VALUE),
    jsonTwice: JSON.stringify(JSON.stringify(VALUE)),
    jsonAscii: JSON.stringify(VALUE).replace("ü", "\\u00fc"),
  };
  for (const [name, form] of Object.entries(forms)) {
    assert.deepEqual(findMarks([mark("bio", VALUE)], logs("before", `x ${form} y`)),
      [{ kind: "bio", container: "backend", lines: 1 }], name);
  }
});

test("finds hex, a Buffer's bytes in JSON, and letters written as \\uXXXX or %XX", () => {
  const value = "mktextabcdefghijkl";
  const bytes = Buffer.from(value);
  const letters = (write: (hex: string) => string): string => [...value]
    .map((one) => write(one.charCodeAt(0).toString(16))).join("");
  const forms = {
    hex: `\\x${bytes.toString("hex")}`,
    buffer: JSON.stringify({ body: Buffer.from(`{"text":"${value}"}`) }),
    unicode: letters((hex) => `\\u00${hex}`),
    unicodeTwice: letters((hex) => `\\\\u00${hex.toUpperCase()}`),
    oneLetter: JSON.stringify(value).replace("m", "\\u006d"),
    percent: letters((hex) => `%${hex}`),
    percentBig: letters((hex) => `%${hex.toUpperCase()}`),
    // As console.log shows a Buffer, and a list of bytes.
    hexSpaced: `<Buffer ${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join(" ")}>`,
    listSpaced: `[ ${[...bytes].join(", ")} ]`,
  };
  for (const [name, form] of Object.entries(forms)) {
    assert.deepEqual(findMarks([mark("text", value)], logs("before", `x ${form} y`)),
      [{ kind: "text", container: "backend", lines: 1 }], name);
  }
});

test("finds base64 of a text that holds the value at any offset", () => {
  for (const before of ["", "a", "ab"]) {
    const wrapped = Buffer.from(`${before}${VALUE} and more`).toString("base64");
    assert.equal(findMarks([mark("key", VALUE)], logs(wrapped)).length, 1, `offset ${before.length}`);
  }
});

test("counts lines for each kind and container and never gives a value or a line", () => {
  const found = findMarks([mark("bio", "mkbio0000001"), mark("handle", "mkhandle0001"), mark("handle", "mkhandle0002")], [
    { container: "redis", text: "mkhandle0001 mkhandle0002\nnothing\nmkhandle0002" },
    { container: "postgres", text: "mkbio0000001" },
  ]);
  assert.deepEqual(found, [
    { kind: "bio", container: "postgres", lines: 1 },
    { kind: "handle", container: "redis", lines: 2 },
  ]);
  assert.doesNotMatch(JSON.stringify(found), /mk/);
});

test("refuses a mark so short that it could appear by chance", () => {
  assert.throws(() => findMarks([mark("key", "tryout")], logs("x")), /too short: key/);
});
