// Puts the review faults (FAULT=...) and the delays (LOOK, LATE_A, LATE_B, LOOKFAIL, READ_LATE, SECOND) into this scratch copy.
// With no variable set the copies behave like head. Run once: node patch.mjs
import { readFileSync, writeFileSync } from "node:fs";

function patch(file, pairs) {
  const url = new URL(`./src/${file}`, import.meta.url);
  let text = readFileSync(url, "utf8");
  for (const [from, to] of pairs) {
    if (text.split(from).length !== 2) throw new Error(`${file}: not exactly one match for ${from}`);
    text = text.replace(from, () => to);
  }
  writeFileSync(url, text);
}

patch("rooms/join-check.ts", [
  ["  const left = Math.floor(deadline - joinClock.now());\n  if (left < 1)",
    `  const fault = process.env.FAULT ?? "";
  const left = fault.startsWith("perWait") ? 650 : Math.floor(deadline - joinClock.now()) + (fault === "plus100" ? 100 : 0);
  if (left < 1)`],
  ["await waitForPhase(deadline, (phase) => attempt(services, eventId, deadline, phase))",
    `await waitForPhase(deadline + (/NoDeadline$/.test(process.env.FAULT ?? "") ? 5_000 : 0), (phase) => attempt(services, eventId, deadline, phase))`],
  ["FOR UPDATE\", [locked.room_name]);\n    await limit();",
    `FOR UPDATE", [locked.room_name]);
    if ((process.env.FAULT ?? "").startsWith("zero")) await db.query("SET LOCAL lock_timeout = 0");
    else if (process.env.FAULT !== "skip") await limit();`],
  ["  } catch {\n    // A probe or database error, or the lock wait ran out",
    "  } catch {\n    if (process.env.FAULT === \"hang\") await new Promise(() => undefined);\n    // A probe or database error, or the lock wait ran out"],
]);

patch("consent/era.ts", [
  ["    [`${remaining}ms`, `${remaining + STATEMENT_TIMEOUT_MARGIN_MS}ms`]);",
    `    process.env.FAULT === "zeroLock" ? ["0ms", \`\${remaining + STATEMENT_TIMEOUT_MARGIN_MS}ms\`]
      : process.env.FAULT === "zeroBoth" ? ["0ms", "0ms"]
      : process.env.FAULT === "statementPlus" ? [\`\${remaining}ms\`, \`\${remaining + 1_250}ms\`]
      : [\`\${remaining}ms\`, \`\${remaining + STATEMENT_TIMEOUT_MARGIN_MS}ms\`]);`],
  ["await readStoredEra(pool, deadline);", `await readStoredEra(pool, deadline + (process.env.FAULT === "plainPlus" ? 1_000 : 0));`],
  ["return await runBarrier(pool, configured, deadline);",
    `return await runBarrier(pool, configured, deadline + (process.env.FAULT === "barrierPlus" ? 1_000 : 0));`],
]);

const look = [
  ["        if (!seen) await new Promise(resolve => setTimeout(resolve, 20));",
    `        if (seen && process.env.LOOK) {
          await new Promise(resolve => setTimeout(resolve, Number(process.env.LOOK)));
          seen = !!(await a.query("SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))")).rowCount;
        }
        if (seen && process.env.LOOKFAIL) await a.query("SELECT no_such_column");
        if (!seen) await new Promise(resolve => setTimeout(resolve, 20));`],
  ["release(a, seen ? 150 : 0), release(b, seen ? 700 : 0)",
    "release(a, seen ? 150 + Number(process.env.LATE_A ?? 0) : 0), release(b, seen ? 700 + Number(process.env.LATE_B ?? 0) : 0)"],
];
patch("join-removal.test.ts", [...look,
  ["      expect(Math.max(...limits)).toBeLessThanOrEqual(650 - firstWaitMs!);",
    `      process.stderr.write(\`LIMITS \${limits} ALLOWED \${650 - firstWaitMs!}\\n\`);
      expect(Math.max(...limits)).toBeLessThanOrEqual(650 - firstWaitMs!);`],
  ["      await listener.close();\n    }\n  }, 20_000);",
    `      await listener.close();
      process.stderr.write(\`FREE total=\${db.pool.totalCount} idle=\${db.pool.idleCount} listening=\${listener.server.listening}\\n\`);
    }
  }, 20_000);`]]);
patch("prev-join-removal.test.ts", look);
patch("pr139-r2-repro.test.ts", [
  ["        await held[index]!.query(\"COMMIT\");",
    "        await held[index]!.query(\"COMMIT\");\n        if (index === 0 && process.env.SECOND) await delay(Number(process.env.SECOND));"],
]);
