// Adds the questions of P5a2 to the two drivers of the reviews before this one. Run once.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
function patch(name, changes) {
  const path = join(here, name);
  let text = readFileSync(path, "utf8");
  for (const [from, into] of changes) {
    if (text.split(from).length !== 2) throw new Error(`${name}: ${text.split(from).length - 1} times: ${from.slice(0, 60)}`);
    text = text.replace(from, () => into);
  }
  writeFileSync(path, text);
}

patch("random.test.ts", [
  ["  const trace = (what: string)", `  /** P5a2: when the server closed each request, which card was last seen, reads of each request that are out. */
  const overAt = new Map<string, number>();
  const refusedByMe = new Set<string>();
  let lastCard: string | null = null;
  let cardSince = 0;
  let coveredBy = "nothing";
  let missingSince: number | null = null;
  const watchCards = () => {
    for (const r of reqs.values()) if (r.status !== "pending" && !overAt.has(r.id)) overAt.set(r.id, clock.now());
    if (phase !== "run") return;
    const a = practice.answer.snapshot();
    const id = a.card?.id ?? null;
    if (id !== null && id !== lastCard) {
      cardSince = clock.now();
      count(\`card drawn after \${coveredBy}\`);
      const over = overAt.get(id);
      // A word may be 12 s old at most: one way there, one back, and the wait for the name.
      if (over !== undefined && clock.now() - over > 12_000) bad.push(\`a dead card drawn after \${coveredBy}\`);
    }
    if (id !== null && overAt.has(id) && clock.now() - Math.max(overAt.get(id)!, cardSince) > 140_000) bad.push("a dead card stands over 140 s");
    lastCard = id;
    if (overlay()) coveredBy = "a call or a ring";
    else if (a.text !== null) coveredBy = "a text";
    else if (a.connecting) coveredBy = "connecting";
    else if (id === null) coveredBy = "nothing";
    const living = [...reqs.values()].some((r) => r.to === ME && r.status === "pending" && !r.held && !refusedByMe.has(r.id) && !yeses.has(r.id)
      && known.has(r.id) && clock.now() - Date.parse(r.createdAt) > 3_000);
    const free = !overlay() && a.text === null && !a.connecting && id === null && practice.snapshot().phase !== "joining";
    if (quiet && living && free) missingSince ??= clock.now();
    else missingSince = null;
    if (missingSince !== null && clock.now() - missingSince > 13_000) bad.push("a living request is not shown, free phone, good network");
  };
  const readsOut = new Map<string, number>();
  const readsOf = new Map<string, number>();
  const trace = (what: string)`],
  ["      if (method === \"GET\") return reply(\"one\", () => viewReq(reqs.get(id)!));", `      if (method === "GET") {
        const theirs = reqs.get(id)!.to === ME;
        if (theirs) {
          count("card reads");
          readsOut.set(id, (readsOut.get(id) ?? 0) + 1);
          readsOf.set(id, (readsOf.get(id) ?? 0) + 1);
          if (readsOut.get(id)! > 1) { count("two reads of one request at once"); if (!yeses.has(id) && !refusedByMe.has(id)) bad.push("two card reads at once"); }
          if (!yeses.has(id) && !refusedByMe.has(id) && overlay()) bad.push("a card read under a call");
          if (readsOf.get(id)! > 25) bad.push("over 25 reads of one request");
        }
        const sent = reply("one", () => viewReq(reqs.get(id)!));
        const done = () => void readsOut.set(id, readsOut.get(id)! - 1);
        void sent.then(done, done);
        return sent;
      }`],
  ["      const { action } = body!;\n", `      const { action } = body!;
      if (action === "decline") {
        if (!refusedByMe.has(id) && !yeses.has(id)) bad.push("a decline nobody asked for");
        declines.set(id, (declines.get(id) ?? 0) + 1);
        if (declines.get(id)! > 3) bad.push("more than three declines");
      }
`],
  ["  const T0 = clock.now();\n", "  const T0 = clock.now();\n  const declines = new Map<string, number>();\n"],
  ["a.card !== null) practice.answer.notNow(a.card.id);", "a.card !== null) { count(\"not now\"); refusedByMe.add(a.card.id); practice.answer.notNow(a.card.id); }"],
  ["    shownLast = line;\n", "    shownLast = line;\n    watchCards();\n"],
]);

patch("random1.test.ts", [
  ["        if (lost === \"hang\") return;\n", "        if (lost === \"hang\") return op === \"one\" || op === \"list\" || op === \"decline\" ? later(9_000, () => reject(new ApiError(\"network\", 0))) : undefined;\n"],
]);
