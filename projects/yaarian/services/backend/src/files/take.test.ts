// T-056 A3: what `take` refuses before the database is asked, and that nothing but tests uses the store yet.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inspect } from "node:util";

import { MAX_FILE_BYTES } from "@yaarian/shared";
import type { Pool } from "pg";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { HttpError } from "../http.js";
import { KINDS, type Kind } from "./kinds.js";
import { createFileStore } from "./store.js";

const KEY = "SECRETKEY_SECRETKEY_01";
const kind = (name: string, maxBytes: number): Kind => ({ name, maxBytes, perDay: 10, lastTenth: false,
  parties: async () => [], rule: async () => {}, use: async () => {} });
// Any use of this pool would throw.
const pool = {} as Pool;
const settings = { pool, maxTotalMb: 1, warn: () => {} };

describe("T-056 A3: take", () => {
  const store = createFileStore({ ...settings, kinds: [kind("small", 1_000), kind("huge", 10 ** 9)] });
  // What `take` answers: what it gave back, or the error it threw.
  function take(name: string, bytes: Buffer, key = KEY, from = store): unknown {
    try {
      return from.take(name, { target: "t", key, bytes });
    } catch (error) {
      return error;
    }
  }
  const word = (answer: unknown) => answer instanceof HttpError ? `${answer.status} ${answer.code}`
    : answer instanceof Error ? answer.message : "taken";
  const sized = (name: string, size: number, key = KEY) => word(take(name, Buffer.alloc(size), key));

  it("takes from one byte to the kind's largest, and never above the largest of any file", () => {
    expect([sized("small", 1), sized("small", 1_000), sized("huge", MAX_FILE_BYTES)])
      .toEqual(["taken", "taken", "taken"]);
    expect([sized("small", 0), sized("small", 1_001), sized("huge", MAX_FILE_BYTES + 1)])
      .toEqual(["400 invalid_request", "413 bad_request", "413 bad_request"]);
  });

  it("refuses an unknown kind and a key of the wrong form", () => {
    expect(sized("photo", 1)).toBe("404 not_found");
    for (const key of ["", KEY.slice(1), `${KEY}x`, `${KEY.slice(1)}=`]) {
      expect(sized("small", 1, key), key).toBe("400 invalid_request");
    }
  });

  it("is not made with a kind that is wrong, so nothing starts with one", () => {
    const made = (...kinds: Kind[]) => word((() => {
      try {
        return createFileStore({ ...settings, kinds });
      } catch (error) {
        return error;
      }
    })());
    for (const bad of [Number.NaN, 0, 1.5, Number.POSITIVE_INFINITY]) {
      expect(made(kind("small", bad)), `maxBytes ${bad}`).toBe("a kind of file is wrong");
      expect(made({ ...kind("small", 1), perDay: bad }), `perDay ${bad}`).toBe("a kind of file is wrong");
    }
    for (const name of ["", "x\ud800", "Small", "1a", "a-b", "a\n"]) {
      expect(made(kind(name, 1)), JSON.stringify(name)).toBe("a kind of file is wrong");
    }
    expect(made(kind("small", 1), kind("small", 2))).toBe("a kind of file is wrong");
    expect(made(kind("a_2", 1), kind("b", 10 ** 9))).toBe("taken");
  });

  const takes = (from: typeof store, name: string, size: number) => word(take(name, Buffer.alloc(size), KEY, from));

  it("holds the limit it checked, also when the kind's own value changes to no number", () => {
    let limit = 123;
    const own = createFileStore({ ...settings, kinds: [{ ...kind("small", 1), get maxBytes() { return limit; } }] });
    expect(takes(own, "small", 124)).toBe("413 bad_request");
    limit = Number.NaN;
    expect([takes(own, "small", 123), takes(own, "small", 124), takes(own, "small", MAX_FILE_BYTES + 1)])
      .toEqual(["taken", "413 bad_request", "413 bad_request"]);
  });

  it("knows no kind that the caller adds to the list afterwards", () => {
    const list = [kind("small", 5)];
    const own = createFileStore({ ...settings, kinds: list });
    list.push(kind("a\ud800", 5), kind("a\ud801", 5));
    expect([takes(own, "a\ud800", 1), takes(own, "a\ud801", 1)]).toEqual(["404 not_found", "404 not_found"]);
  });

  it("holds the names it checked, also when a kind's own name changes", () => {
    let name = "alpha";
    const own = createFileStore({ ...settings, kinds: [{ ...kind("x", 5), get name() { return name; } }] });
    name = "a\ud800";
    expect([takes(own, "alpha", 1), takes(own, "a\ud800", 1)]).toEqual(["taken", "404 not_found"]);
  });

  it("knows no kind of its own", () => {
    expect(KINDS).toEqual([]);
    expect(word(take("small", Buffer.alloc(1), KEY, createFileStore(settings)))).toBe("404 not_found");
  });

  it("gives back nothing that shows what it took", () => {
    const held = take("small", Buffer.from("PRIVATE-BYTES"));
    expect([held, Object.isFrozen(held)]).toEqual([{}, true]);
  });

  it("lets no content or key out of a refusal", () => {
    const content = Buffer.from("PRIVATE-BYTES".repeat(100));
    const errors = [take("small", content), take("photo", content), take("small", content, `${KEY}x`)];
    expect(errors.map(word)).toEqual(["413 bad_request", "404 not_found", "400 invalid_request"]);
    const seen = errors.map((error) => inspect(error, { showHidden: true, depth: 8 })).join();
    for (const secret of ["PRIVATE", "50 52 49 56", "SECRETKEY"]) expect(seen).not.toContain(secret);
  });

  // The server's sources among these files, for both checks below: what `tsc` compiles, without the tests.
  const sourcesOf = (files: string[]) => files.filter((file) => /\.[mc]?ts$/.test(file) && !/\.test\.[mc]?ts$/.test(file));

  it("reads every kind of TypeScript source, and no test", () => {
    expect(sourcesOf(["a.ts", "next.mts", "b/next.cts", "a.test.ts", "a.test.mts", "a.test.cts", "a.sql"]))
      .toEqual(["a.ts", "next.mts", "b/next.cts"]);
  });

  // The check below reads names that are written out. So no import may make its name at run time.
  it("has no import whose name is not written out, anywhere in the server", () => {
    const src = fileURLToPath(new URL("../", import.meta.url));
    const computed = (code: string) => {
      const found = (node: ts.Node): boolean => (ts.isCallExpression(node)
        && node.expression.kind === ts.SyntaxKind.ImportKeyword && !ts.isStringLiteralLike(node.arguments[0]!))
        // `createRequire` loads by a name that neither check reads, so no source has it.
        || ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && node.text === "createRequire")
        || ts.forEachChild(node, found) === true;
      return found(ts.createSourceFile("x.ts", code, ts.ScriptTarget.Latest));
    };
    const sources = sourcesOf(readdirSync(src, { recursive: true, encoding: "utf8" }));
    // The controls: what is refused, what is allowed, and that the list holds the server's sources.
    expect(['void import(name)', 'void import("./a/" + "b.js")', 'void import(`./${a}.js`)'].map(computed))
      .toEqual([true, true, true]);
    expect(['import { createRequire } from "node:module";', 'nodeModule["createRequire"](import.meta.url)',
      'import { "createRequire" as load } from "node:module";'].map(computed)).toEqual([true, true, true]);
    expect(['export { "createRequire" as load } from "node:module";', 'const { "createRequire": load } = nodeModule;',
      'const { ["createRequire"]: load } = nodeModule;'].map(computed)).toEqual([true, true, true]);
    expect(['nodeModule[("createRequire")]', 'nodeModule["createRequire" as const]',
      'Reflect.get(nodeModule, "createRequire")', '({ "createRequire": load } = nodeModule);',
      'const key = "createRequire"; nodeModule[key];'].map(computed)).toEqual([true, true, true, true, true]);
    // On purpose: nothing needs the name as a plain string either, and a false alarm costs nothing.
    expect(computed('export const label = "createRequire";')).toBe(true);
    expect(['void import("./a.js")', "type A = import('./a.js').B"].map(computed)).toEqual([false, false]);
    expect(sources).toContain("app.ts");
    expect(sources.filter((file) => computed(readFileSync(join(src, file), "utf8")))).toEqual([]);
  });

  it("is imported by nothing but tests and the named files", () => {
    const src = fileURLToPath(new URL("../", import.meta.url));
    // What a source imports from the folder of files.
    const fromFiles = (file: string) => ts.preProcessFile(readFileSync(join(src, file), "utf8"), true, true)
      .importedFiles.filter(({ fileName }) => fileName.startsWith("."))
      .map(({ fileName }) => join(dirname(file), fileName)).filter((path) => path.startsWith("files/"));
    const outside = sourcesOf(readdirSync(src, { recursive: true, encoding: "utf8" }))
      .filter((file) => !file.startsWith("files/"));
    // The controls: the list is the server's sources, and the check does see an import of the store.
    expect([outside.includes("app.ts"), fromFiles("files/take.test.ts").length > 0]).toEqual([true, true]);
    // The route that gives a file out (A7) and the receiver that takes one in (A6), with a type of its own. Not the store.
    expect(outside.flatMap((file) => fromFiles(file).map((path) => `${file} ${path}`)).sort()).toEqual(
      ["give", "kinds", "receive-parts", "receive"].map((name) => `app.ts files/${name}.js`));
  });
});
