// Review only (F10, O). In memory only. The first three are the f8b-o faults, taken over unchanged; the rest are mine.
const old = require("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-048/f8b-o/faults.js");
const box = (from, to) => ({ file: "viewmodel/safetyOutbox.ts", from, to });
const field = box("  private readonly arrived = new Set<number>();\n", "  private readonly arrived = new Set<number>();\n  private readonly remembered = new Map<string, number>();\n");
const GUARD = "    this.settled(since);\n    if (this.closed) return;\n";
module.exports = {
  p1_guardAlsoScoped: old.p1_guardAlsoScoped,
  p1_clearWhateverIsInherited: old.p1_clearWhateverIsInherited,
  p2_refusedBecomesFriendship: old.p2_refusedBecomesFriendship,
  // a NEW map that keeps the words and that close() forgets
  o1_newMapNotCleared: [field, box("    const key = keyOf(request);\n    const marks =", "    const key = keyOf(request);\n    this.remembered.set(key, since);\n    const marks =")],
  // a NEW map, cleared by nobody, written only after the late answer (before the guard)
  o2_newMapWrittenLate: [field, box(GUARD, "    this.settled(since);\n    this.remembered.set(key, since);\n    if (this.closed) return;\n")],
  // the guard holds for a report only
  o3_guardOnlyReports: box(GUARD, "    this.settled(since);\n    if (this.closed && request.kind === \"report\") return;\n"),
  // the guard is taken before the wait instead of after it
  o4_guardBeforeWait: [box(GUARD, "    this.settled(since);\n    if (wasClosed) return;\n"), box("    let accepted = true;\n    try {\n      if (request.kind === \"report\") await", "    let accepted = true;\n    const wasClosed = this.closed;\n    try {\n      if (request.kind === \"report\") await")],
  // the guard also fires while the box is open
  o5_guardAlways: box(GUARD, "    this.settled(since);\n    if (!accepted) return;\n"),
  // not a fault: a closed guard in started() too
  adviceStarted: box("  started(request: SafetyRequest): number {\n", "  started(request: SafetyRequest): number {\n    if (this.closed) return 0;\n"),
};
