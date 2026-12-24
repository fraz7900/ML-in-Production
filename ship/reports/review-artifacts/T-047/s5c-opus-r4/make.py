"""Builds a scratch copy of the server with switchable faults, and one test that plays every form of the offer test.

Run once from the root of a worktree at a22911d0: python3 -I data/t047-s5c-opus-r4/make.py
Then, in data/t047-s5c-opus-r4: node_modules/.bin/vitest run src/review-matrix.test.ts -t matrix --maxWorkers=1
"""
import os
import shutil
import subprocess
from pathlib import Path

ROOT = Path.cwd()
OUT = ROOT / "data/t047-s5c-opus-r4"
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

v3 = OUT / "src/consent/v3.ts"
v3.write_text(patched((BACKEND / "src/consent/v3.ts").read_text(), [
    ("const CONSENT_CAPS: BudgetCaps = { statementCapMs: 1_500, lockCapMs: 1_000 };",
     "const R = () => (globalThis as any).review ?? {};\n"
     "const CONSENT_CAPS: BudgetCaps = { statementCapMs: 1_500, get lockCapMs() { return R().cap ?? 1_000; } };"),
    ("  const { rows, scope } = await loadThenWarm(db, services, request, update.writer);\n  if (!update.enabled)",
     "  if (R().approach) await sleep(R().approach);\n"
     "  const waitFrom = Date.now();\n"
     "  const { rows, scope } = await loadThenWarm(db, services, request, update.writer);\n"
     "  const waited = Date.now() - waitFrom;\n"
     "  if (R().after) await sleep(R().after);\n"
     "  if (R().failAfter && waited > R().failAfter) throw new Error('review');\n"
     "  if (R().at) request.arrivedAt = R().at(request.arrivedAt, waited);\n  if (!update.enabled)"),
    ("      return changeWithin(pool, { ms: Math.floor(remainingMs(timing.deadline)), caps: CONSENT_CAPS, release: () => untilRelease(timing) },\n"
     "        (db, deliver) => writeConsent(db, services, timing, deliver, id, me, update));",
     "      const go = (t: Arrival) => changeWithin(pool, { ms: Math.floor(remainingMs(t.deadline)), caps: CONSENT_CAPS, release: () => untilRelease(t) },\n"
     "        (db, deliver) => writeConsent(db, services, t, deliver, id, me, update));\n"
     "      if (!R().retry) return go(timing);\n"
     "      return go(timing).catch(() => go({ ...timing, arrivedAt: Date.now() }));"),
]))


def show(commit: str) -> str:
    return subprocess.run(["git", "show", f"{commit}:{TEST}"], check=True, capture_output=True, text=True).stdout


def between(text: str, start: str, end: str) -> str:
    begin = text.index(start, text.index(TITLE)) + len(start)
    return text[begin:text.index(end, begin)]


HEAD_END = "    }));\n\n  it.concurrent(\"is not mounted"
ROUND = "judgedRounds(async () => {\n"
original = between(show("097613cf"), "async () => {\n", "  });\n\n  it.concurrent(\"is not mounted")
r608 = between(show("608f522d"), ROUND, HEAD_END)
r873 = between(show("873baf8d"), ROUND, HEAD_END)
head_text = show("a22911d0")
head = between(head_text, ROUND, HEAD_END)
# The repair to be tried: the wait began at least holdMs before COMMIT was asked, and the request came before the wait.
repair = patched(head, [
    ("!== 200 || !judgesExpiry) return;", "!== 200) return;"),
    ("toBeLessThan(held.commitAsked + 60_000)", "toBeLessThan(held.commitAsked - holdMs + 60_000)"),
])
STOOD = "        const stoodMs = stood();\n"


def logged(body: str) -> str:
    stands = ("        if (R.stand) block(R.stand);\n"
              "        if (R.stand2) { await sleep(60); block(R.stand2); }\n")
    note = "        note.push(`${response.statusCode} held ${held.letGo - before} stood ${stoodMs}`);\n"
    return patched(body, [
        ("        const response = await running;\n", stands + "        const response = await running;\n"),
        (STOOD, STOOD + note),
    ])


matrix = f"""  it("matrix", async () => {{
    const block = (ms: number) => {{ const end = Date.now() + ms; while (Date.now() < end); }};
    type R = Record<string, any>;
    let R: R = {{}};
    const original = async (_note: string[]) => {{
{original}    }};
    const r608 = (note: string[]) => judgedRounds(async () => {{
{logged(r608)}    }});
    const r873 = (note: string[]) => judgedRounds(async () => {{
{logged(r873)}    }});
    const head = (holdMs: number, judgesExpiry: boolean) => (note: string[]) => judgedRounds(async () => {{
{logged(head)}    }});
    const repair = (holdMs: number) => (note: string[]) => judgedRounds(async () => {{
{logged(repair)}    }});
    const forms: Record<string, (note: string[]) => Promise<void>> = {{
      original, r608, r873, short: head(100, true), long: head(700, false), repair100: repair(100), repair700: repair(700),
    }};
    const faults: Record<string, R> = {{
      clean: {{}},
      late500: {{ at: (t: number) => t + 500 }},
      late200: {{ at: (t: number) => t + 200 }},
      early500: {{ at: (t: number) => t - 500 }},
      ttl30: {{ at: (t: number) => t - 30_000 }},
      afterWait: {{ at: () => Date.now() }},
      restampLongWait: {{ at: (t: number, waited: number) => (waited > 500 ? Date.now() : t) }},
      retryRestamp: {{ cap: 500, retry: true }},
      halfWait: {{ at: (t: number, waited: number) => t + waited / 2 }},
      minusWait: {{ at: (t: number, waited: number) => t - waited }},
      cap500: {{ cap: 500 }},
      cap650: {{ cap: 650 }},
      cap50: {{ cap: 50 }},
      fail500LongWait: {{ failAfter: 500 }},
    }};
    const delays: Record<string, R> = {{
      pauses: {{ approach: 600, stand: 450, after: 100, stand2: 450 }},
      stand450: {{ stand: 450 }},
      approach500: {{ approach: 500 }},
      after900: {{ after: 900 }},
      after1100: {{ after: 1_100 }},
    }};
    // Many registrations from one address: without this the limiter answers 429 after a few faults.
    const {{ RateLimiter }} = await import("./limits.js");
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined as never);
    // These two were plain in the first run (faults-first.log) and need no second one.
    delete faults.early500;
    delete faults.ttl30;
    const pick = process.env.REVIEW_SET === "delays" ? delays : faults;
    for (const [fault, set] of Object.entries(pick)) {{
      R = set;
      (globalThis as any).review = set;
      const play = async ([form, run]: [string, (note: string[]) => Promise<void>]) => {{
        const note: string[] = [];
        const result = await run(note).then(() => "green", (e: Error) => `RED ${{e.message.split("\\n")[0]!.slice(0, 90)}}`);
        console.log(`MATRIX ${{fault}} | ${{form}} | ${{result}} | ${{note.join(" ; ")}}`);
      }};
      // One after the other: a standstill stops the whole process, so it would hit the other forms too.
      if (pick === delays) for (const entry of Object.entries(forms).slice(2, 7)) await play(entry);
      // At most three beside each other, so that they do not queue for the pool.
      else for (const [from, to] of [[0, 3], [3, 5], [5, 7]]) await Promise.all(Object.entries(forms).slice(from, to).map(play));
    }}
    (globalThis as any).review = {{}};
  }}, 600_000);

"""
marker = "  it.concurrent(\"is not mounted when"
# The unchanged test in the whole file, only with its numbers written out, and with a switch for one fault.
(OUT / "src/review-whole.test.ts").write_text(patched(head_text, [
    (STOOD, STOOD + "        console.log(`WHOLE hold=${holdMs} status=${response.statusCode} waited=${Math.round(held.letGo - held.began)} "
                    "held=${held.letGo - before} commitAsked=${held.commitAsked - before} stood=${stoodMs}`);\n"),
    ("  let counter = 0;\n",
     "  let counter = 0;\n  if (process.env.REVIEW_LATE) (globalThis as any).review = { at: (t: number) => t + Number(process.env.REVIEW_LATE) };\n"),
]))
(OUT / "src/review-matrix.test.ts").write_text(patched(head_text, [(marker, matrix + marker)]))
