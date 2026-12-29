// Scratch: changes the source while it loads, one fault by FAULT (several: joined with +). No tracked file changes.
const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/projects/yaarian/services/backend";

const LINE = "/src/auth/sign-in-line.ts", BARRED = "/src/auth/barred.ts", FILES = "/src/files/receive.test.ts";
const UPLOADS = "Array.from({ length: 300 }, () => upload(port, nobody))";
const faults = {
  // Not a fault: prints how long the 291 answers took, against the waiters' one second.
  measure: [[FILES, "const strangers = ", "const started = performance.now();\n    const strangers = "],
    [FILES, "expect(line.counts()).toEqual([1, 0, 8]);", "process.stderr.write(`MARGIN ${Math.round(performance.now() - started)} ms\\n`);\n    expect(line.counts()).toEqual([1, 0, 8]);"]],
  "820": [[LINE, "setTimeout(expire, end - now)", "setTimeout(expire, end)"]],
  "821-exact": [[LINE, "if (performance.now() >= end)", "if (performance.now() > end)"]],
  "821-count": [[LINE, "if (!next.go()) continue;", "if (!next.go()) { this.#inFront = 0; continue; }"]],
  "850": [[BARRED, "error.status === 403 && ", ""]],
  "855-beside": [[LINE, "if (!queue) throw full();", "if (!queue || this.#back.size >= 8) throw full();"]],
  // The last stranger's upload is sent 1.3 s late.
  "855-late": [[FILES, UPLOADS, "Array.from({ length: 300 }, (_, i) => i < 299 ? upload(port, nobody)\n" +
    "      : { answer: () => pause(1_300).then(() => upload(port, nobody).answer()) } as ReturnType<typeof upload>)"]],
  // The test as it was: without the two looks at the line.
  "old-855": [[FILES, "expect(line.counts()).toEqual([1, 0, 8]);", ""], [FILES, "expect(line.counts()).toEqual([1, 0, 9]);", ""]],
};

const chosen = (process.env.FAULT ?? "").split("+").filter(Boolean).flatMap((name) => {
  if (!faults[name]) throw new Error(`no fault ${name}`);
  return faults[name];
});

export default {
  root,
  cacheDir: "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/t056-line-small/vite",
  plugins: [{
    name: "fault",
    enforce: "pre",
    transform(code, id) {
      let out = code;
      for (const [file, from, to] of chosen.filter(([file]) => id === root + file)) {
        if (out.split(from).length !== 2) throw new Error(`not once in ${file}: ${from}`);
        out = out.replace(from, () => to);
      }
      if (out !== code) process.stderr.write(`FAULTED ${id.slice(root.length)}\n`);
      return out === code ? undefined : out;
    },
  }],
  // No cache of transformed files: it would hand one run the code of another FAULT.
  test: { testTimeout: 15_000, hookTimeout: 15_000, dir: "src", fsModuleCache: false },
};
