// Single faults of the reviewer. Applied by transform.cjs while jest reads the file; no tracked file is changed.
const c = "src/calls/CallController.ts";
const r = "src/calls/callRuntime.ts";
const s = "src/calls/callScope.ts";
const l = "src/ui/CallLayer.tsx";

const earlier = require("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-041/s7-p1-opus-r1/faults.cjs");
// The faults behind 2101, 2102 and 2111, unchanged.
const open = ["friend-act-union", "p1-401-is-no-answer", "p1-other-4xx-is-server", "p1-logs-the-failure", "p1-logs-a-refused-reply", "p1-limit-texts-swapped", "p1-one-text-for-two-words", "p1-list-of-one", "p2a-signal-dropped"];

module.exports = {
  ...Object.fromEntries(open.map((name) => [name, earlier[name]])),
  // Friends' calls
  "f-fallback-someone": [l, "(snapshot.practice === undefined ? UNKNOWN_FRIEND : UNKNOWN_PERSON)", "UNKNOWN_PERSON"],
  "f-joined-friend-dropped": [c, "slot.practice !== null && slot.phase === \"joining\"", "slot.phase === \"joining\""],
  "f-end-not-sent-on-loss": [c, "this.retire(reason, unjoinedPractice(slot), end);", "this.retire(reason, unjoinedPractice(slot), slot.practice === null ? noop : end);"],
  "f-act-not-tracked": [r, "act: (callId, action, signal) => track(deps.api.act(callId, action, signal))", "act: (callId, action, signal) => deps.api.act(callId, action, signal)"],
  "f-ring-deadline-hidden": [c, "slot.phase === \"outgoingStarting\" || slot.practice !== null ? null", "slot.phase !== \"incomingRinging\" ? null"],
  "f-ring-expiry-ends-the-call": [c, "else this.retire(\"expired\");", "else this.failLocally(slot, \"expired\");"],
  "f-peer-absent-lost": [c, "if (!unjoinedPractice(slot)) return this.retire(this.remoteEndReason(slot, reason));", "if (!unjoinedPractice(slot)) return this.retire(reason);"],
  // Which call, which slot
  "p-not-mine": [c, "|| !mine ||", "||"],
  "p-role-swapped": [c, "const role: CallRole = request.requester === selfId ? \"caller\" : \"callee\";", "const role: CallRole = request.requester === selfId ? \"callee\" : \"caller\";"],
  "p-after-destroy": [c, "if (this.destroyed || this.deps.practiceApi === undefined ||", "if (this.deps.practiceApi === undefined ||"],
  "p-without-adapter": [c, "this.deps.practiceApi === undefined || !mine", "!mine"],
  "p-ended-word-blocked": [c, "join.onOver(false);", "join.onOver(true);"],
  "p-no-deadline-check-first": [c, "    this.checkDeadlines();\n    if (this.slot !== null && this.snapshot().overlay)", "    if (this.slot !== null && this.snapshot().overlay)"],
  "p-second-slot-check-gone": [c, "    if (this.slot !== null) return false; // a subscriber took it meanwhile\n", ""],
  // The word, the End, the sound
  "p-over-before-media-release": [c, "    this.releaseMedia(slot.media); // before", "    slot.practice?.over(reason === \"blocked\");\n    this.releaseMedia(slot.media); // before"],
  "p-connected-before-capture": [c, "    if (!this.isCurrent(active)) return;\n    try {", "    if (!this.isCurrent(active)) return;\n    joining.practice?.connected();\n    try {"],
  "p-late-room-kept": [c, "if (slot === null || !this.isCurrent(joining)) return this.releaseMedia(join);", "if (slot === null) return;\n    if (!this.isCurrent(joining)) return this.releaseMedia(join);"],
  "p-abort-not-sent-when-dropped": [c, "    slot.abort.abort();\n    slot.reads?.close();\n    this.emit();", "    if (!drop) slot.abort.abort();\n    slot.reads?.close();\n    this.emit();"],
  "p-unconnected-handle-kept": [c, "      this.releaseMedia(join); // F-T-015-709", "      // F-T-015-709"],
  "p-reads-not-closed-when-dropped": [c, "    slot.reads?.close();\n    this.emit();\n    send();", "    if (!drop) slot.reads?.close();\n    this.emit();\n    send();"],
  "p-end-twice": [c, "if (action === \"end\") this.endSent.add(callId);", "if (action === \"end\" && !practice) this.endSent.add(callId);"],
  "p-block-sends-end": [c, "if (isLive(this.slot) && this.slot.peerId === peerId) this.retire(\"blocked\");", "if (isLive(this.slot) && this.slot.peerId === peerId) this.failLocally(this.slot, \"blocked\");"],
  "p-limit-timer-only": [c, "    this.checkDeadlines(); // a delayed timer must not let a late practice join through\n", ""],
  "p-limit-25": [c, "PRACTICE_JOIN_LIMIT_MS = 20_000", "PRACTICE_JOIN_LIMIT_MS = 25_000"],
  "p-limit-from-the-call": [c, "const deadlineMs = this.deps.now() + PRACTICE_JOIN_LIMIT_MS;", "const deadlineMs = Date.parse(call.createdAt) + PRACTICE_JOIN_LIMIT_MS;"],
  // Reads
  "p-read-through-friend": [c, "const practiceApi = practice ? this.deps.practiceApi : undefined;", "const practiceApi = undefined as PracticeCallApi | undefined;\n    void practice;"],
  "p-read-accepted-ends": [c, "if (view.call.state === \"ended\") this.endedByServer(slot, \"ended\");", "this.endedByServer(slot, \"ended\");"],
  "p-mismatch-ends-the-call": [c, "if (!matchesPracticeIdentity(view.call, slot)) return this.retire(\"mismatch\");", "if (!matchesPracticeIdentity(view.call, slot)) return this.failLocally(slot, \"mismatch\");"],
  // Name and privacy
  "n-name-stays-after-close": [r, "overlayShown(snapshot));", "true);"],
  "n-name-stays-after-sign-out": [r, "    keptPeer = null;\n    controller.destroy();", "    controller.destroy();"],
  "n-friend-name-loses": [r, "found ?? snapshot.practice?.peerName ?? undefined", "snapshot.practice?.peerName ?? found"],
  "n-logs-the-name": [c, "    const { call, request } = join;", "    const { call, request } = join;\n    console.info(\"join\", join.peerName, call.id);"],
  "n-logs-the-word": [c, "    this.emit();\n    send(); // the End", "    this.emit();\n    if (slot.practice !== null) console.warn(\"over\", reason, slot.callId);\n    send(); // the End"],
  "n-reads-a-profile-at-over": [s, "blockPeer: (peerId) => scope.api.block({ accountId: peerId }),", "blockPeer: async (peerId) => {\n        await scope.api.block({ accountId: peerId });\n        await scope.api.listFriends();\n      },"],
};
