// Copies the saved probes into this folder. Only names (database, folder, tmux socket) and the words listed in WORDS change.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const here = new URL(".", import.meta.url).pathname;
const saved = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-053/";
const NAMES = [["yaarian_k3os_test", "yaarian_k3po_test"], ["yaarian_k3ns_test", "yaarian_k3po_test"],
  ["yaarian_k3ms_test", "yaarian_k3po_test"], ["data/k3o-s", "data/k3p-o"], ["./old/m/c2/kit.js", "./c2/kit.js"],
  ['["-S", "../../../../data/k3p-o/tmp/"+socket,', '["-L", "k3po_"+socket,']];
// K3o changed this sentence on purpose (792). K3p clears before a page with a notice, so that page no longer shares a screen
// with the menu: two probes look for it on its own screen; what they count stays.
const WORDS = {
  "routes.probe.test.ts": [['"cannot be read"', '"could not be read"'],
    ['const p=pages(await k.stand(["4",a.handle,"close","4",a.handle,"cancel","q"],{pool}))',
      'const p=pages(await k.stand(["4",a.handle,"close","4",a.handle,"cancel","q"],{pool})).filter(s=>s.includes("Type code"))']],
  "entry.probe.test.ts": [['expect(screens.join(" ")).toContain(', 'expect(pages.map(p=>p.join(" ")).slice(-3).join(" ")).toContain(']],
};
const FILES = [
  ["k3o-s/s/kit.ts", "s/kit.ts"], ["k3o-s/c2/kit.ts", "c2/kit.ts"], ["k3o-s/session.mts"], ["k3o-s/before.mts"],
  ["k3o-s/tty.probe.test.ts"], ["k3o-s/entry.probe.test.ts"], ["k3o-s/routes.probe.test.ts"], ["k3o-s/code.probe.test.ts"],
  ["k3o-s/state.probe.test.ts"], ["k3o-s/more.probe.test.ts"], ["k3o-s/refusal.probe.test.ts"],
  ["k3n-s/loops.probe.test.ts"], ["k3n-s/progress.probe.test.ts"], ["k3n-s/said.probe.test.ts"], ["k3m-o/sweep.probe.test.ts"],
];
for (const dir of ["s", "c2", "tmp", "logs"]) mkdirSync(here + dir, { recursive: true });
for (const [from, to = from.split("/").at(-1)] of FILES) {
  let text = readFileSync(saved + from, "utf8");
  for (const [a, b] of [...NAMES, ...(WORDS[to] ?? [])]) text = text.replaceAll(a, b);
  if (/k3[a-z]s_test/.test(text)) throw new Error(`another reviewer's database in ${from}`);
  writeFileSync(here + to, text);
}
console.log("copied", FILES.length);
