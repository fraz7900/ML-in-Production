"""Builds the fault and delay variants in this scratch copy only. Run once, from this folder."""
from pathlib import Path


def patched(text: str, pairs: list[tuple[str, str]]) -> str:
    for old, new in pairs:
        if text.count(old) != 1:
            raise SystemExit(f"{text.count(old)} matches for: {old[:80]}")
        text = text.replace(old, new)
    return text


src = Path("src")

v3 = src / "consent/v3.ts"
v3.write_text(patched(v3.read_text(), [
    ("const CONSENT_CAPS: BudgetCaps = { statementCapMs: 1_500, lockCapMs: 1_000 };",
     "const R = () => (globalThis as any).review ?? {};\n"
     "const CONSENT_CAPS: BudgetCaps = { statementCapMs: 1_500, get lockCapMs() { return R().cap ?? 1_000; } };"),
    ("  const { rows, scope } = await loadThenWarm(db, services, request, update.writer);\n  if (!update.enabled)",
     "  if (R().approach) await sleep(R().approach);\n"
     "  if (R().fail) throw new Error('review');\n"
     "  const { rows, scope } = await loadThenWarm(db, services, request, update.writer);\n"
     "  if (R().after) await sleep(R().after);\n"
     "  if (R().seal) request.arrivedAt = Date.now();\n  if (!update.enabled)"),
]))

offer = (src / "consent-v3-routes.test.ts").read_text()
START = '  it.concurrent("seals the offer expiry at t+60 s from ingress however long the lock wait (W5, F-T-030-1202)", () =>\n    judgedRounds(async () => {\n'
(src / "review-offer.test.ts").write_text(patched(offer, [
    (START,
     """  const MODES: Record<string, (n: number) => Record<string, number | boolean>> = {
    clean: () => ({}),
    cap500: () => ({ cap: 500 }),
    cap650: () => ({ cap: 650 }),
    late500once: (n) => (n === 1 ? { fail: true, look: 1_200 } : {}),
    late500always: () => ({ fail: true, look: 1_200 }),
    sealAck: () => ({ seal: true, ack: 100 }),
    ack: () => ({ ack: 100 }),
    ack350once: (n) => (n === 1 ? { ack: 350 } : {}),
    look600: () => ({ look: 600 }),
    look1200once: (n) => (n === 1 ? { look: 1_200 } : {}),
    stand1950once: (n) => (n === 1 ? { stand: 1_950 } : {}),
    conn2100once: (n) => (n === 1 ? { conn: 2_100 } : {}),
    noLock: () => ({ noLock: true }),
    approach500: () => ({ approach: 500 }),
    approach800once: (n) => (n === 1 ? { approach: 800 } : {}),
    approach800: () => ({ approach: 800 }),
    corner400: () => ({ approach: 600, stand: 400 }),
    corner500: () => ({ approach: 620, stand: 500 }),
    twoStands: () => ({ approach: 300, stand: 450, after: 100, stand2: 450 }),
    slowAfter550: () => ({ approach: 620, after: 550 }),
    slowAfter1100: () => ({ after: 1_100 }),
    slowAfter1350: () => ({ after: 1_350 }),
  };
  it.each(Object.keys(MODES))("%s seals the offer expiry", (mode) => {
    let n = 0;
    return judgedRounds(async () => {
      const R: Record<string, any> = MODES[mode]!(++n);
      (globalThis as any).review = {};
      const block = (ms: number) => { const end = Date.now() + ms; while (Date.now() < end); };
"""),
    ("        await ownerRow(f)(holder);\n        const before = Date.now();",
     """        if (!R.noLock) await ownerRow(f)(holder);
        (globalThis as any).review = R;
        const query = holder.query.bind(holder) as (...a: any[]) => Promise<any>;
        let looks = 0;
        (holder as any).query = async (...a: any[]) => {
          if (R.look && looks++ === 0) await sleep(R.look);
          const r = await query(...a);
          if (a[0] === "COMMIT" && R.ack) await sleep(R.ack);
          return r;
        };
        const connect = suite.pool.connect;
        if (R.conn) (suite.pool as any).connect = async (...a: any[]) => {
          if (typeof a[0] === "function") return (connect as any).apply(suite.pool, a);
          (suite.pool as any).connect = connect;
          await sleep(R.conn);
          return (connect as any).call(suite.pool);
        };
        const before = Date.now();"""),
    ("        const response = await running;\n        const stoodMs = stood();",
     """        (holder as any).query = query;
        if (R.stand) block(R.stand);
        if (R.stand2) { await sleep(60); block(R.stand2); }
        const response = await running;
        const stoodMs = stood();
        (suite.pool as any).connect = connect;
        (globalThis as any).review = {};
        console.log(`ROUND ${mode} ${n} status=${response.statusCode} seen=${held.seen} gap=${held.gapMs} waited=${Math.round(held.letGo - held.began)} held=${held.letGo - before} stood=${stoodMs}`);"""),
    ("""        await holder.query("ROLLBACK");
        holder.release();
      }
    }));

  it.concurrent("is not mounted when""",
     """        await holder.query("ROLLBACK");
        delete (holder as any).query;
        holder.release();
      }
    });
  });

  it.concurrent("is not mounted when"""),
]))

# The unchanged test in the whole file, only with its numbers written out.
(src / "review-whole.test.ts").write_text(patched(offer, [
    ("        const stoodMs = stood();",
     "        const stoodMs = stood();\n"
     "        console.log(`WHOLE status=${response.statusCode} waited=${Math.round(held.letGo - held.began)} held=${held.letGo - before} stood=${stoodMs}`);"),
]))

backend = (src / "backend.test.ts").read_text()
(src / "review-token.test.ts").write_text(patched(backend, [
    ('  it("returns the same token 404 for real and fake calls without locking their account rows", async () => {',
     '  it.each(["clean", "hang", "wait", "reject"])("%s token 404", async (mode) => {\n'
     '    const lookStart = Date.now();'),
    ("      let settled = false;\n      const requests = Promise.all([token(outsider, call.id), token(outsider, newOpaqueId(\"call\"))])",
     """      let settled = false;
      const slow = async () => {
        if (mode === "hang") await new Promise(() => undefined);
        if (mode === "wait") await db.pool.query("SELECT id FROM accounts WHERE id = $1 FOR UPDATE", [a.accountId]);
        if (mode === "reject") throw new Error("review reject");
        return token(outsider, call.id);
      };
      const requests = Promise.all([slow(), token(outsider, newOpaqueId("call"))])"""),
    ("      locked.release();\n    }\n  }, 15_000);",
     "      locked.release();\n      console.log(`TOKEN ${mode} holder released after ${Date.now() - lookStart} ms`);\n    }\n  }, 15_000);"),
]))
