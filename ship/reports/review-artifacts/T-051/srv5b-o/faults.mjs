// Changes made in memory only. Each [from, to] must match exactly once.
const J = "j5a-together.test.ts";
const C = "staff/clean-text.ts";

const secondClose = (what) => ["\n  return app;\n}\n\nexport async function startServer", `
  if (options.maintenance) {
    const close = app.close.bind(app);
    let closes = 0;
    app.close = (() => {
      closes += 1;
      if (closes !== 2) return close();
      console.log("SRV5BP second close reached");
      return ${what};
    }) as unknown as typeof app.close;
  }
  return app;
}

export async function startServer`];
const keepSuite = ["  return { pool, config: readConfig(",
  "  (globalThis as any).keptPools = [...((globalThis as any).keptPools ?? []), pool];\n  return { pool, config: readConfig("];
const keepProxy = ["  const proxy = createServer((client) => {",
  "  const proxy = (globalThis as any).keptProxy = createServer((client) => {"];
// Stands after each faulted case: did every later clean-up of that case still run?
const observer = `
it("SRV5BP observer", () => {
  const seen = { fakeTimers: vi.isFakeTimers(), ping: vi.isMockFunction(Redis.prototype.ping),
    job: vi.isMockFunction(smallClean.startSmallClean), loop: vi.isMockFunction(erasing.createEraseLoop),
    interval: vi.isMockFunction(globalThis.setInterval),
    openPools: (globalThis as any).keptPools.filter((p: any) => !p.ended).length,
    proxyListening: (globalThis as any).keptProxy?.listening ?? false };
  console.log("SRV5BP observed " + JSON.stringify(seen) + " pools " + (globalThis as any).keptPools.length);
  expect(seen).toEqual({ fakeTimers: false, ping: false, job: false, loop: false, interval: false, openPools: 0, proxyListening: false });
});
`;
const close = (what) => ({ file: "j5a-together", t: "601:|602:|610:|SRV5BP",
  edits: { "app.ts": [secondClose(what)], "test-db.ts": [keepSuite], [J]: [keepProxy] }, append: { [J]: observer } });

// A possible repair of the time test: ten times longer texts of the two hidden signs.
const longer = ['["\\u202e", 1_000], ["\\ud800", 1_000]', '["\\u202e", 10_000], ["\\ud800", 10_000]'];

export const repaired = (all) => ({
  "longer-clean": { edits: { "staff/clean-text.test.ts": [longer] } },
  "longer-sq-hidden": { edits: { ...all["sq-hidden"].edits, "staff/clean-text.test.ts": [longer] } },
});

const planted = {
  "close-fine": close("close()"),
  "close-error": close('close().catch(() => undefined).then(() => { throw new Error("planted second close"); })'),
  "close-never": close("new Promise(() => undefined)"),
  "close-string": close('Promise.reject("planted string")'),
  "close-undefined": close("Promise.reject(undefined)"),

  // What WINDOW is there for: the whole rest is segmented for each letter.
  "sq-window": { edits: { [C]: [["line.slice(from, from + WINDOW)", "line.slice(from)"]] } },
  // My own: the whole line is spread into signs for each letter.
  "sq-spread": { edits: { [C]: [["    const size = columns(part);",
    "    if ([...line].length === 0) throw new Error(\"never\");\n    const size = columns(part);"]] } },
  // One kind only: the empty lines are kept in a list that is copied for each.
  "sq-empty": { edits: { [C]: [["  let empty = 0;\n  const close", "  let empty = 0;\n  let seen: string[] = [];\n  const close"],
    ["      empty += 1;\n", "      seen = [...seen, line];\n      empty = seen.length;\n"],
    ["    empty = 0;\n  };", "    empty = 0;\n    seen = [];\n  };"]] } },
  // One kind only: the pile so far is counted again for each combining sign.
  "sq-pile": { edits: { [C]: [["    if (COMBINING.test(sign)) marks += 1;",
    "    if (COMBINING.test(sign)) marks = [...pile.slice(0, end + dropped + 1)].length;"]] } },
  // One kind only: hidden signs are replaced one at a time, each search from the start.
  "sq-hidden": { edits: { [C]: [["  line.replace(SHOWN, numbered)", "  oneByOne(line)"],
    ["// Signs are shown before controls go", `function oneByOne(line: string): string {
  let left = line;
  for (let at = left.search(SHOWN); at >= 0; at = left.search(SHOWN)) {
    const sign = String.fromCodePoint(left.codePointAt(at)!);
    left = left.slice(0, at) + numbered(sign) + left.slice(at + sign.length);
  }
  return left;
}
// Signs are shown before controls go`]] } },
};

export const faults = { ...planted, ...repaired(planted) };

faults["longer-sq-window"] = { edits: { [C]: planted["sq-window"].edits[C], "staff/clean-text.test.ts": [longer] } };
