const T055 = "e1f5619757274d937ef7a25bcae25e8f855d8d4d";
const T053 = "bc1f3e4383ae995ed9b912744567564f517d3a51";
const s = (...names) => names.map((name) => `src/staff/${name}.test.ts`);
const GREEN = "refused-code-is-unsure,bio-of-newer-account,preserved-meanwhile-closed,closing-not-in-decisions";
const near = {
  codes: s("codes", "k3c2-codes", "k3i-repro", "k3i-missing", "k3k-repro", "k3h-repro", "k3h-missing"),
  decide: s("decide", "k3d1-repro", "k3d2-points", "k3f-repro", "k3g-closings", "bio", "lift-and-end"),
  menu: s("k3m-rule", "k3m-sorting", "k3k-repro", "k3l-fresh", "k3h-repro", "k3i-repro", "k3j-repro", "k3j-missing"),
  read: s("read", "report", "bio", "decisions", "k3h-repro", "k3e-repro", "nobody-can-tell", "truth"),
  main: s("main", "k3m-terminal", "k3l-terminal", "k3k-terminal", "k3i-terminal"),
  store: s("store", "k3f-repro", "k3e-repro", "decisions"),
  opener: ["src/bio-opener.test.ts", "src/bio-opener-missing.test.ts", "src/auth/replace.test.ts"],
};
const wide = [...new Set([...near.codes, ...near.decide, ...near.menu, ...near.read, ...near.store, "src/staff/rest.test.ts", "src/staff/command.test.ts"])];
const fault = (set, ...names) => names.map((name) => ({ label: `fault-${name}`, fault: name, args: ["--bail=1", ...near[set]] }));
export default {
  clean: Object.entries(near).filter(([key]) => key !== "main").map(([key, args]) => ({ label: `clean-${key}`, args })),
  "clean-main": [{ label: "clean-main", args: near.main }],
  f1: fault("codes", "asked-before-writes", "invite-waits-forever", "refused-code-is-unsure", "lost-closing-says-nothing-done", "closing-tells-nobody", "closing-without-line"),
  f2: [...fault("decide", "deletion-not-compared", "same-bar-again-not-seen", "bio-of-deleted-emptied", "bio-of-newer-account"), ...fault("store", "preserved-meanwhile-closed")],
  f3: fault("menu", "closing-not-remembered", "old-result-under-new", "other-account-closed", "report-word-after-enter", "pair-goes-in-circles"),
  f4: fault("read", "closing-not-in-decisions", "bio-line-not-in-decisions", "deleted-bio-shown", "own-bar-counts-not-own"),
  last: [{ label: "lastline", probe: "lastline" }],
  f5: ["limit-not-for-null", "limit-by-the-minute", "bio-with-a-call", "unknown-prompt-throws", "opener-language-lost"]
    .map((name) => ({ label: `fault-${name}`, fault: name, args: ["--bail=1", "src/bio-opener-missing.test.ts"] })),
  f6: [{ label: "fault-number-kept-by-living", fault: "number-kept-by-living", args: ["--bail=1", ...s("k3h-missing")] }],
  f7: [{ label: "fault-548", fault: "preserved-meanwhile-closed", args: ["--bail=1", ...s("k3h-repro")] },
    { label: "fault-661", fault: "number-kept-by-living", args: ["src/auth/replace.test.ts", "src/auth/invitations.test.ts", "src/auth/register.test.ts", ...s("k3c1b", "codes", "k3c2-codes")] }],
  f8: [1, 2, 3, 4].flatMap((n) => [
    { label: `fault-661-own-${n}`, fault: "number-kept-by-living", args: [...s("k3h-missing"), "-t", "661:"] },
    { label: `fault-661-535-${n}`, fault: "number-kept-by-living", args: [...s("k3c1b"), "-t", "535 a"] }]),
  // Faults in the command that a terminal test starts.
  c1: [{ label: "child-asked-before-writes", child: "asked-before-writes", args: ["--bail=1", ...s("k3k-terminal")] }],
  c2: ["last-line-hides-unknown-code", "last-line-after-q"].map((name) => ({ label: `child-${name}`, child: name,
    args: ["--bail=1", ...s("k3m-terminal", "k3l-terminal", "k3k-terminal")] })),
  // The four faults that stayed green near their place, together, over the staff tests they have not met.
  g1: [{ label: "g1", fault: GREEN, args: s("codes", "k3c2-codes", "k3i-repro", "k3i-missing", "k3k-repro") }],
  g2: [{ label: "g2", fault: GREEN, args: s("k3m-rule", "k3m-sorting", "k3l-fresh", "k3h-repro", "k3h-missing", "k3j-repro", "k3j-missing") }],
  g3: [{ label: "g3", fault: GREEN, args: s("k3c1b", "k3d1-repro", "k3d2-points", "k3e-repro", "k3f-repro", "k3g-closings", "decide") }],
  g4: [{ label: "g4", fault: GREEN, args: [...s("store", "store-migration", "read", "read-shape", "report", "decisions", "bio"), "src/lock-sites.staff.test.ts"] }],
  g5: [{ label: "g5", fault: GREEN, args: [...s("lift-and-end", "truth", "rest", "command", "nobody-can-tell", "tell", "main"), "src/auth/delete-account.test.ts"] }],
  // A fault that stayed green, against the wide set: env WIDE=<name>
  // The rest of the staff tests for a fault of codes.ts, in two halves of about a minute.
  resta: [{ label: `resta-${process.env.WIDE}`, fault: process.env.WIDE, args: ["--bail=1", ...s("decisions", "k3g-closings", "k3m-rule", "k3m-sorting", "k3l-fresh", "k3j-repro", "k3j-missing")] }],
  restb: [{ label: `restb-${process.env.WIDE}`, fault: process.env.WIDE, args: ["--bail=1", ...s("k3c1b", "k3d1-repro", "k3e-repro", "k3f-repro", "lift-and-end", "truth", "rest", "command", "nobody-can-tell", "tell")] }],
  wide: [{ label: `wide-${process.env.WIDE}`, fault: process.env.WIDE, args: ["--bail=1", ...wide] }],
  sweep: [{ label: "sweep", probe: "sweep" }],
  said: [{ label: "said", probe: "said" }],
  said53: [{ label: "said-base", probe: "said", base: T053 }],
  sweep53: [{ label: "sweep-base", probe: "sweep", base: T053 }],
  people: [{ label: "people", probe: "people" }],
  bio435: [{ label: "bio435-head", probe: "bio435" }, { label: "bio435-base", probe: "bio435", base: T055 }],
  "old-m": [{ label: "old-m", probe: "old/m/loops,old/m/notice,old/m/screen" }],
  "old-m-tty": [{ label: "old-m-tty", probe: "old/m/own/pause,old/m/own/route,old/m/own/terminal" }],
  "old-k": [{ label: "old-k", probe: "old/k/ack,old/k/extra,old/k/fresh,old/k/state,old/k/own/truth" }],
  "old-k-races": [{ label: "old-k-races", probe: "old/k/own/races" }],
  "old-k-tty": [{ label: "old-k-tty", probe: "old/k/c/hold,old/k/c/resume,old/k/own/cut,old/k/own/final,old/k/own/redraw" }],
  "old-k-tty2": [{ label: "old-k-tty2", probe: "old/k/own/tty" }],
  T053: [{ label: "people-base", probe: "people", base: T053 }],
};
