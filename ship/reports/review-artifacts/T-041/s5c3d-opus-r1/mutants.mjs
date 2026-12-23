// REVIEW S5c3d: single breakages, applied in memory while a file loads. No tracked file is changed.
const loop = "rooms/occupancy.ts";
const calls = "calls/routes.ts";
const replace = "auth/replace.ts";
const last = "  await endRequestsOf(db, deliver, delivery, old.id);\n  await endCallOf(tx, old.id); // the last step that can wait (design of S6)\n";
const tooOld = "const tooOld = !running && [...watch.newcomers].some((identity) => !people.has(identity));";
export const MUTANTS = {
  // 1421
  missedRequestPool: { file: calls, from: "const pool = pushPool(services.pool);", to: "const pool = services.pool;" },
  missedAlways: { file: calls, from: "async () => (await pool.query(\"SELECT 1 FROM accounts WHERE id = $1 AND status <> 'closed'\", [account])).rowCount === 1", to: "async () => true" },
  foregroundAsBefore: { file: "delivery.ts", from: "pushPools.set(writer, pools.delivery);", to: "pushPools.set(writer, pools.foreground);" },
  // 1423
  missedActiveOnly: { file: calls, from: "status <> 'closed'", to: "status = 'active'" },
  callFirst: { file: replace, from: last, to: "  await endCallOf(tx, old.id);\n  await endRequestsOf(db, deliver, delivery, old.id);\n" },
  // 1422: the two forced orders
  closingWaits: { file: replace, from: " FOR UPDATE SKIP LOCKED\n  `, [accountId]", to: " FOR UPDATE\n  `, [accountId]" },
  closingNoLock: { file: replace, from: " FOR UPDATE SKIP LOCKED\n  `, [accountId]", to: "\n  `, [accountId]" },
  closingNoEnd: { file: replace, from: "  await endCallOf(tx, old.id); //", to: "  //" },
  // 1441, 1442
  guardOld: { file: loop, from: tooOld, to: tooOld.replace("!running", "!watch.alone") },
  guardNoRunning: { file: loop, from: tooOld, to: tooOld.replace("!running && ", "") },
  guardOff: { file: loop, from: tooOld, to: "const tooOld = false;" },
  // 1064
  notAwaited: { file: loop, from: "clearInterval(timer); await running; }", to: "clearInterval(timer); }" },
  // What the retry may hide: every second closing is stored, and the reply is a 503 all the same.
  storedBut503: { file: replace, from: `          return await change(services.pool, (db, deliver) => attempt({ db, deliver, services, slotted }, input),
            Math.floor(remainingMs(deadline)));
`, to: `          const done = await change(services.pool, (db, deliver) => attempt({ db, deliver, services, slotted }, input),
            Math.floor(remainingMs(deadline)));
          const count = globalThis as unknown as { closings?: number };
          if (slotted && done.kind === "created" && (count.closings = (count.closings ?? 0) + 1) % 2) throw new HttpError(503, "internal");
          return done;
` },
  // Only a closing that ends a live call: refused every second time, rolled back.
  liveCall503: { file: replace, from: `{ cause: "hangup", by: accountId, closeRoom: "later" });
`, to: `{ cause: "hangup", by: accountId, closeRoom: "later" });
  const count = globalThis as unknown as { closings?: number };
  if (call && (count.closings = (count.closings ?? 0) + 1) % 2) throw new HttpError(503, "internal");
` },
  // The same without storing anything: every second closing is refused for no reason and rolled back.
  spurious503: { file: replace, from: "  await endCallOf(tx, old.id); // the last step that can wait (design of S6)\n", to: `  await endCallOf(tx, old.id);
  const count = globalThis as unknown as { closings?: number };
  if ((count.closings = (count.closings ?? 0) + 1) % 2) throw new HttpError(503, "internal");
` },
};
