"""Scratch copy of the server with switchable faults, and the original and both new cases of the offer test side by side.

Run from the root of a worktree at 0e5a59a2: python3 -I data/t047-s5c-opus-r5/make.py
Then, in data/t047-s5c-opus-r5: REVIEW_SET=faults|quick|hold node_modules/.bin/vitest run src/review.test.ts -t matrix
"""
import os
import shutil
import subprocess
from pathlib import Path

ROOT = Path.cwd()
OUT = ROOT / "data/t047-s5c-opus-r5"
BACKEND = ROOT / "projects/yaarian/services/backend"
TEST = "projects/yaarian/services/backend/src/consent-v3-routes.test.ts"
TITLE = "seals the offer expiry at t+60 s from ingress however long the lock wait"


def patched(text: str, pairs: list[tuple[str, str]]) -> str:
    for old, new in pairs:
        if text.count(old) != 1:
            raise SystemExit(f"{text.count(old)} matches for: {old[:80]}")
        text = text.replace(old, new)
    return text


for name in ("src", "migrations", "test-fixtures"):
    shutil.copytree(BACKEND / name, OUT / name, dirs_exist_ok=True)
shutil.copy(BACKEND / "package.json", OUT / "package.json")
if not (OUT / "node_modules").exists():
    os.symlink(ROOT / "projects/yaarian/node_modules", OUT / "node_modules")

(OUT / "src/consent/v3.ts").write_text(patched((BACKEND / "src/consent/v3.ts").read_text(), [
    ("const CONSENT_CAPS: BudgetCaps = { statementCapMs: 1_500, lockCapMs: 1_000 };",
     "const R = () => (globalThis as any).review ?? {};\n"
     "const CONSENT_CAPS: BudgetCaps = { statementCapMs: 1_500, get lockCapMs() { return R().cap ?? 1_000; } };"),
    ("  const { rows, scope } = await loadThenWarm(db, services, request, update.writer);\n  if (!update.enabled)",
     "  const waitFrom = Date.now();\n"
     "  const { rows, scope } = await loadThenWarm(db, services, request, update.writer);\n"
     "  const waited = Date.now() - waitFrom;\n"
     "  if (R().failAfter && waited > R().failAfter) throw new Error('review');\n"
     "  if (R().at) request.arrivedAt = R().at(request.arrivedAt, waited);\n  if (!update.enabled)"),
    ("      return changeWithin(pool, { ms: Math.floor(remainingMs(timing.deadline)), caps: CONSENT_CAPS, release: () => untilRelease(timing) },\n"
     "        (db, deliver) => writeConsent(db, services, timing, deliver, id, me, update));",
     "      const go = (t: Arrival) => changeWithin(pool, { ms: Math.floor(remainingMs(t.deadline)), caps: CONSENT_CAPS, release: () => untilRelease(t) },\n"
     "        (db, deliver) => writeConsent(db, services, t, deliver, id, me, update));\n"
     "      if (!R().retry) return go(timing);\n"
     "      return go(timing).catch(() => go({ ...timing, arrivedAt: Date.now() }));"),
]))

# lookLate: time between the look that found the wait and the hold. back: the wall clock is set back between them.
(OUT / "src/pr139-lock-wait.ts").write_text(patched((BACKEND / "src/pr139-lock-wait.ts").read_text(), [
    ("  if (waited !== undefined) await delay(Math.max(0, holdMs - waited));\n  const commitAsked = Date.now();",
     "  const R = (globalThis as any).review ?? {};\n"
     "  if (R.lookLate) await delay(R.lookLate);\n"
     "  if (waited !== undefined) await delay(Math.max(0, holdMs - waited));\n"
     "  const commitAsked = Date.now() - (R.back ?? 0);"),
]))


def show(commit: str) -> str:
    return subprocess.run(["git", "show", f"{commit}:{TEST}"], check=True, capture_output=True, text=True).stdout


def between(text: str, start: str, end: str) -> str:
    begin = text.index(start, text.index(TITLE)) + len(start)
    return text[begin:text.index(end, begin)]


original = between(show("097613cf"), "async () => {\n", "  });\n\n  it.concurrent(\"is not mounted")
head_text = show("0e5a59a2")
head = between(head_text, "judgedRounds(async () => {\n", "    }));\n\n  it.concurrent(\"is not mounted")
STOOD = "        const stoodMs = stood();\n"
# The room is what the new limit leaves for this reply; a right server is red when it is 0 or less.
head = patched(head, [(STOOD, STOOD
    + "        const room = response.statusCode === 200 ? held.commitAsked - holdMs + 60_000 + 50\n"
      "          - openReceipt(reply(response).offer.receipt, f.a.accountId, f.id, 1)!.expiresAt : NaN;\n"
      "        note.push({ status: response.statusCode, held: held.letGo - before, stood: stoodMs, room });\n")])

matrix = f"""  it("matrix", async () => {{
    type Note = {{ status: number; held: number; stood: number; room: number }};
    type R = Record<string, any>;
    const original = async (_note: Note[]) => {{
{original}    }};
    const head = (holdMs: number) => (note: Note[]) => judgedRounds(async () => {{
{head}    }});
    const {{ RateLimiter }} = await import("./limits.js");
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined as never);
    const play = async (run: (note: Note[]) => Promise<void>) => {{
      const note: Note[] = [];
      const result = await run(note).then(() => "green", (e: Error) => `RED ${{e.message.split("\\n")[0]!.slice(0, 90)}}`);
      return {{ result, note }};
    }};
    const written = (note: Note[]) => note.map(n => `${{n.status}} held ${{n.held}} stood ${{n.stood}} room ${{n.room.toFixed(1)}}`).join(" ; ");
    const sets: Record<string, Record<string, R>> = {{
      faults: {{
        clean: {{}},
        late500: {{ at: (t: number) => t + 500 }},
        late200: {{ at: (t: number) => t + 200 }},
        late160: {{ at: (t: number) => t + 160 }},
        early500: {{ at: (t: number) => t - 500 }},
        ttl30: {{ at: (t: number) => t - 30_000 }},
        afterWait: {{ at: () => Date.now() }},
        restampLongWait: {{ at: (t: number, waited: number) => (waited > 500 ? Date.now() : t) }},
        retryRestamp: {{ cap: 500, retry: true }},
        halfWait: {{ at: (t: number, waited: number) => t + waited / 2 }},
        quarterWait: {{ at: (t: number, waited: number) => t + waited / 4 }},
        minusWait: {{ at: (t: number, waited: number) => t - waited }},
        cap50: {{ cap: 50 }},
        cap500: {{ cap: 500 }},
        cap650: {{ cap: 650 }},
        fail500LongWait: {{ failAfter: 500 }},
      }},
      hold: {{
        lookLate50: {{ lookLate: 50 }},
        lookLate300: {{ lookLate: 300 }},
        back20: {{ back: 20 }},
        back45: {{ back: 45 }},
        back100: {{ back: 100 }},
      }},
    }};
    const pick = process.env.REVIEW_SET ?? "faults";
    if (pick === "quick") {{
      (globalThis as any).review = {{}};
      const rooms: Record<string, number[]> = {{ short: [], long: [] }};
      let red = 0, repeated = 0;
      const one = async (form: string, holdMs: number) => {{
        const {{ result, note }} = await play(head(holdMs));
        if (result !== "green") {{ red++; console.log(`QUICK ${{form}} ${{result}} ${{written(note)}}`); }}
        repeated += note.length - 1;
        rooms[form]!.push(...note.map(n => n.room));
      }};
      for (let i = 0; i < Number(process.env.REVIEW_ROUNDS ?? 25); i++) await Promise.all([one("short", 100), one("long", 700), one("short", 100), one("long", 700)]);
      for (const [form, all] of Object.entries(rooms)) {{
        const sorted = all.filter(Number.isFinite).sort((x, y) => x - y);
        const at = (part: number) => sorted[Math.floor(part * (sorted.length - 1))]!.toFixed(1);
        console.log(`QUICK ${{form}} rounds ${{all.length}} room min ${{at(0)}} median ${{at(0.5)}} p90 ${{at(0.9)}} max ${{at(1)}}`);
      }}
      console.log(`QUICK red ${{red}} repeated ${{repeated}}`);
    }} else for (const [name, set] of Object.entries(sets[pick]!)) {{
      (globalThis as any).review = set;
      const forms = {{ original, short: head(100), long: head(700) }};
      const lines = await Promise.all(Object.entries(forms).map(async ([form, run]) => {{
        const {{ result, note }} = await play(run);
        return `MATRIX ${{name}} | ${{form}} | ${{result}} | ${{written(note)}}`;
      }}));
      console.log(lines.join("\\n"));
    }}
    (globalThis as any).review = {{}};
  }}, 600_000);

"""
marker = "  it.concurrent(\"is not mounted when"
(OUT / "src/review.test.ts").write_text(patched(head_text, [(marker, matrix + marker)]))
