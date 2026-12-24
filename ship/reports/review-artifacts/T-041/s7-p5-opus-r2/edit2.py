import pathlib
p = pathlib.Path("faults.mjs"); t = p.read_text()
def r(a, b):
    global t
    assert t.count(a) == 1, (t.count(a), a[:70]); t = t.replace(a, b)
r('t041-s7-p5-opus-r1/probes', 't041-s7-p5-opus-r2/probes')
r('''"block-tie": [[M, "?? -Infinity) >= startedAt", "?? -Infinity) > startedAt"]],''', '')
r('''"block-forgets-others": [[M, "blockedAt: { ...gone.blockedAt, [input.accountId]: now }", "blockedAt: { [input.accountId]: now }"]]''',
  '''"block-forgets-others": [[M, "blocked: [...gone.blocked, input.accountId]", "blocked: [input.accountId]"]]''')
r('''[[Y, 'if (slot !== "free") return set(state, { ...answering, joinSent: false }', 'if (slot === "talking") return set(state, { ...answering, joinSent: false }']]''',
  '''[[Y, 'if (slot !== "free") return waitForSlot', 'if (slot === "talking") return waitForSlot']]''')
r('''[[Y, 'if (input.request.status !== "pending") return say', 'if (input.request.status === "closed") return say']]''',
  '''[[Y, 'if (input.request.status !== "pending" || gone) return say', 'if (input.request.status === "closed" || gone) return say']]''')
r('''to(state);\\n    case "close"', 'return answering.joinSent ? to({ ...state, answering: null }) : to(state);\\n    case "close"']]''',
  '''to(state);\\n    case "joinOver"', 'return answering.joinSent ? to({ ...state, answering: null }) : to(state);\\n    case "joinOver"']]''')
r('''"late-foreign-accept-stops-decline": [[L, 'return step === "await" ? done(leaving, id) : keep(leaving);\\n    case "failed"', 'return done(leaving, id);\\n    case "failed"']]''',
  '''"late-foreign-accept-stops-decline": [[L, 'return step === "await" ? done(leaving, id) : keep(leaving);\\n    case "failed"', 'return done(leaving, id);\\n    case "failed"']],
  // Round 2: the fixes
  "r2-slot-anew": [[Y, 'answering.slotWait === "none" ? [timer("slot"', 'true ? [timer("slot"']],
  "r2-slot-over-forgotten": [[Y, 'if (answering.slotWait === "over") return giveUp(state, answering, "end");', ""]],
  "r2-slot-ignored-join-out": [[Y, 'set(state, { ...answering, slotWait: "over" }) : giveUp', "to(state) : giveUp"]],
  "r2-slot-cuts-join": [[Y, 'return joinSent ? set(state, { ...answering, slotWait: "over" }) : giveUp', "return giveUp"]],
  "r2-no-net": [[Y, 'return joinSent ? giveUp(state, answering, "end") : to(state);', "return to(state);"]],
  "r2-net-without-end": [[Y, 'return joinSent ? giveUp(state, answering, "end") : to(state);', 'return joinSent ? say(state, answering, "setup_failed") : to(state);']],
  "r2-net-always": [[Y, 'return joinSent ? giveUp(state, answering, "end") : to(state);', 'return giveUp(state, answering, "end");']],
  "r2-net-18s": [[Y, "JOIN_NET_MS = 25_000", "JOIN_NET_MS = 18_000"]],
  "r2-over-ends": [[Y, 'return step === "joining" ? say(state, answering, "setup_failed") : to(state);', 'return step === "joining" ? giveUp(state, answering, "end") : to(state);']],
  "r2-over-any-step": [[Y, 'return step === "joining" ? say(state, answering, "setup_failed") : to(state);', 'return say(state, answering, "setup_failed");']],
  "r2-over-ignored": [[Y, 'return step === "joining" ? say(state, answering, "setup_failed") : to(state);', "return to(state);"]],
  "r2-joined-ignored": [[Y, 'return step === "joining" ? to({ ...state, answering: null }) : to(state);', "return to(state);"]],
  "r2-refused-any-step": [[Y, 'return step === "joining" ? waitForSlot(state, answering) : to(state);', "return waitForSlot(state, answering);"]],
  "r2-busy-after-join": [[Y, '!answering.joinSent && input.slot === "free";', '(input.slot === "free") !== answering.joinSent;']],
  "r2-gone-ignored": [[Y, '"pending" || gone)', '"pending")']],
  "r2-marker-false-joins": [[Y, "view.acceptedByThisSession !== true", "view.acceptedByThisSession === undefined"]],
  "r2-marker-no-text": [[Y, 'if (view.acceptedByThisSession !== true) return say(state, answering, "setup_failed");', "if (view.acceptedByThisSession !== true) return { state: { ...state, answering: null }, effects: [], over };"]],
  "r2-marker-declines": [[Y, 'if (view.acceptedByThisSession !== true) return say(state, answering, "setup_failed");', "if (view.acceptedByThisSession !== true) return giveUp(state, answering);"]],
  "r2-older-list": [[M, "if (startedAt < state.listedAt) return state;", ""]],
  "r2-equal-list-dropped": [[M, "if (startedAt < state.listedAt) return state;", "if (startedAt <= state.listedAt) return state;"]],
  "r2-listed-not-kept": [[M, "known: Object.fromEntries(kept), listedAt: startedAt }", "known: Object.fromEntries(kept) }"]],
  "r2-blocked-event": [[M, "request.recipient !== state.me || state.blocked.includes(request.requester)", "request.recipient !== state.me"]],
  "r2-blocked-only-event": [[M, "return requests.reduce((all, request) => admit(all", "return requests.reduce((all, request) => admit({ ...all, blocked: [] }"]],
  "r2-cleanup-takes-front-read": [[L, 'if (input.type === "read") return keep(leaving);', ""], [L, 'case "readAfter": {', 'case "read":\\n    case "readAfter": {']],
  "r2-front-takes-cleanup-read": [[Y, 'if (input.type === "readAfter") return to(state);', ""], [Y, 'case "read":\\n', 'case "read":\\n    case "readAfter":\\n']],
  "r2-front-read-failure-costs-try": [[L, '(step === "readRequest" ? "readAfter" : step)) return keep', '(step === "readRequest" ? "readAfter" : step) && !(of === "read" && step === "readRequest")) return keep']]''')
r('''const wanted = process.argv.slice(2);''', '''const only = process.env.ONLY; // e.g. ONLY=Random: just that test file
const wanted = process.argv.slice(2);''')
r(''': ["practiceAnswer.*\\\\.test\\\\.ts$"],''', ''': [`practiceAnswer${only ?? ".*"}\\\\.test\\\\.ts$`],''')
r('join(dir, "jest.log")', 'join(dir, `jest${only ?? ""}.log`)')
r('join(dir, "jest.config.json")', 'join(dir, `jest${only ?? ""}.config.json`)')
p.write_text(t)
