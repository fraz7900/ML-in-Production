// REVIEW: single breakages of rooms/media.ts, applied in memory while the file loads. No file of the repository is changed.
const file = "/src/rooms/media.ts";
const ask = "      if (!mayAsk()) throw new HeldTooLong();\n";
const sign = "      const signal = AbortSignal.timeout(RPC_TIMEOUT_MS);\n";
const held = "/src/calls-held-row.test.ts";
const slowAnswer = "1_200);\n    const reply = what";
const quickAnswer = "what === \"the signing\" ? 1_100 : 1_200);\n    const reply = what";
export const MUTANTS = {
  limitPlusHalf: [[file, "LIVE_HOLD_MS = 4_000 - 500", "LIVE_HOLD_MS = 4_000"]],
  limitMinusHalf: [[file, "LIVE_HOLD_MS = 4_000 - 500", "LIVE_HOLD_MS = 3_000"]],
  limitPlusOneMs: [[file, "LIVE_HOLD_MS = 4_000 - 500", "LIVE_HOLD_MS = 3_501"]],
  // The question comes before the signing instead of after it.
  askBeforeSigning: [[file, ask, ""], [file, sign, ask + sign]],
  // No question at all in one place.
  probeNotAsked: [[file, "(await rooms([callId], mayAsk))", "(await rooms([callId]))"]],
  removeNotAsked: [[file, "{ room: callId, identity }, mayAsk)", "{ room: callId, identity })"]],
  deleteNotAsked: [[file, "{ room: callId }, mayAsk);", "{ room: callId });"]],
  secondLookNotAsked: [[file, "const current = await probe(callId, mayAsk);", "const current = await probe(callId);"]],
  lastLookNotAsked: [[file, "if (await probe(callId, mayAsk)) throw", "if (await probe(callId)) throw"]],
  confirmNotAsked: [[file, "return await probe(callId, mayAsk) === null;", "return await probe(callId) === null;"]],
  confirmSwallows: [[file, "if (failure instanceof HeldTooLong) throw failure;", ""]],
  // HeldTooLong read as an ordinary failure.
  lookSwallows: [[file, "error instanceof HeldTooLong ? \"late\" as const : undefined", "(void error, undefined)"]],
  lookReadsGone: [[file, "error instanceof HeldTooLong ? \"late\" as const : undefined", "error instanceof HeldTooLong ? null : undefined"]],
  repairProbeCounts: [[file, "    const room = await look(services.media, callId, mayAsk);".slice(2) + "\n  if (room === undefined || room === \"late\") return postponeCleanup(db, services, callId, room === \"late\");",
    "  const room = await look(services.media, callId, mayAsk);\n  if (room === undefined || room === \"late\") return postponeCleanup(db, services, callId);"]],
  pendingProbeCounts: [[file, "      if (room === undefined || room === \"late\") return postponeCleanup(db, services, callId, room === \"late\");",
    "      if (room === undefined || room === \"late\") return postponeCleanup(db, services, callId);"]],
  repairLookNotAsked: [[file, "await look(services.media, callId, mayAsk)", "await look(services.media, callId, () => true)"]],
  pendingLookNotAsked: [[file, "await look(media, callId, mayAsk)", "await look(media, callId, () => true)"]],
  // The submitted signing case with 1.1 s answers instead of 1.2 s: alone, with the early question, and without its delay.
  signing1100: [[held, slowAnswer, quickAnswer]],
  signing1100Early: [[held, slowAnswer, quickAnswer], [file, ask, ""], [file, sign, ask + sign]],
  signing1100NoDelay: [[held, slowAnswer, quickAnswer], [held, "setTimeout(resolve, 600)", "setTimeout(resolve, 0)"]],
  endedToo: [[file, "!live || performance", "performance"]],
};
