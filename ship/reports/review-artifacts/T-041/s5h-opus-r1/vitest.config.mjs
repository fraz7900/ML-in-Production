// Scratch config: runs a test file of the backend, or the reviewer's own cases, with at most one planted fault (S5H_FAULT).
// The fault is made while the file is loaded; no source file is changed. A fault that no longer matches the source fails.
const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/services/backend";
const FAULTS = {
  // stored is set before the COMMIT instead of after it
  storedBeforeCommit: ["safety/routes.ts", "{ afterCommit: () => { stored = true; } }", "{ beforeCommit: () => { stored = true; } }"],
  // the room is only recorded, never tried at once
  roomLater: ["safety/routes.ts", 'by: me, closeRoom: "now" }', 'by: me, closeRoom: "record" }'],
  // the clean-up is not recorded in the transaction, only tried
  notRecorded: ["rooms/media.ts", "await recordRoomCleanup(db, callId, staleSid);\n  deliver.required(", "deliver.required("],
  // the failure of the first try is logged under the old general code
  wrongCode: ["app.ts", 'logging.warnNotice("block_room_close_failed")', 'logging.warnRoomCleanup()'],
  // the code is not on the allow list, so the line vanishes
  notAllowed: ["logging.ts", '"call_must_end_failed", "block_room_close_failed",', '"call_must_end_failed",'],
  // no limit of one line a minute
  everyTime: ["app.ts", 'logging.warnNotice("block_room_close_failed")', 'logging.logger.error("block_room_close_failed")'],
  // block.applied only after the room was tried
  appliedLate: ["safety/routes.ts", 'deliver([me], (account) => delivery.event([account], { type: "block.applied", accountId: other }));',
    'deliver.required(() => { delivery.event([me], { type: "block.applied", accountId: other }); });'],
  // the call's end is told as "ended", which shows the block
  endedReason: ["calls/end.ts", 'by === null ? "ended" : "hangup"', '"ended"'],
};
const chosen = process.env.S5H_FAULT;
let planted = 0;
export default {
  root,
  plugins: chosen ? [{
    name: "s5h-fault", enforce: "pre",
    transform(code, id) {
      const [file, from, to] = FAULTS[chosen];
      if (!id.split("?")[0].endsWith(`/services/backend/src/${file}`)) return undefined;
      if (code.split(from).length !== 2) throw new Error(`fault ${chosen} does not match exactly once`);
      planted++;
      return { code: code.replace(from, () => to), map: null };
    },
    buildEnd() { if (!planted) console.log(`fault ${chosen} was never loaded`); },
  }] : [],
  server: { fs: { strict: false } },
  test: { globals: true, maxWorkers: 1, testTimeout: 40_000, hookTimeout: 30_000,
    ...(process.env.S5H_OWN ? { include: ["/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/t041-s5h-opus-r1/*.case.ts"], dir: "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/t041-s5h-opus-r1" } : {}) },
};
