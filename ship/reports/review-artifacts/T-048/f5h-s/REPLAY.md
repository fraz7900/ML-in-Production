# F5h · S · c137fb0e867eb73ab593b3354cd0a8880493c350

Four PASS verdicts. Delta from d8b6aead. No new findings.

From the worktree root with this folder at data/f5h-s and existing dependencies and shared dist. Copied by cp from T-048/f5g-s (orders, a, e, hand, saved/remount, jest.config, faulty, faults) and T-048/f5g-o (g, h). No internal paths or assertions changed. cmp verified identical copies, including both sets of helpers and f5f-o/a.test.ts. Review config adds only in-memory substitutions. before-box.txt and before-app.txt are git show of the matching d8b6aead sources, before-panel.txt is ReportPanel.tsx from 637021c2. Only the panel differs between those bases in mobile/src.

```sh
cd projects/yaarian/apps/mobile
review_f5h() {
  ../../node_modules/.bin/jest --config ../../../../data/f5h-s/review.config.js --runInBand --no-cache --clearMocks --forceExit --verbose --testPathPatterns="$1" --testNamePattern="$2"
}
review_f5h 'data/f5h-s/(orders|a|e|g|h)\.test' '^(?!.*he wrote this.*Block question)'
APPSIDE=1 review_f5h '__tests__/(f5[hg]App|f5App|t033-s3f-two-lines)\.test' '.'
review_f5h 'data/f5h-s/extra\.test' '.'
FAULT=d8 review_f5h 'data/f5h-s/(orders|g|a|extra)\.test' 'bar( |-timeout )|barred, 204,|A4 |throw aborts|Block fallback|practice failed'
FAULT=old637 review_f5h 'data/f5h-s/(orders|g|a|extra)\.test' 'bar( |-timeout )|barred, 204,|A4 |throw aborts|Block fallback|practice failed'
APPSIDE=1 FAULT=dropBare review_f5h '__tests__/f5hApp\.test' '.'
APPSIDE=1 FAULT=claimTooLate review_f5h '__tests__/f5hApp\.test' '.'
APPSIDE=1 FAULT=spokenOnlyFree review_f5h '__tests__/f5gApp\.test' 796
FAULT=forgetOuter review_f5h 'data/f5h-s/extra\.test' nested
```

- saved.log has 182 passes. Excluded eight known Block-confirmation cases with words. app.log has 147 passes. The first two runs used the copied jest.config.js directly, equivalent to review.config.js without a fault.
- 802 (orders, 8) and 807 (G1, 8) fail only at d8b6aead. For 797 the reverse G1 order (8) fails on both bases. A4 logs, without asserting, zero after lift on both bases and one at head on each OS. 795 E1 passes 12/12, including one thanks for two real 204s. 796 A3 passes 6/6.
- Covered forms clear quietly. Uncovered matching failures claim first. Rebuild, Try again, call form H1, ring over chat and leaving a form showed no duplicate. The retry failure passes unseen=false. The Block fallback still reloads friends only on an unseen Block.
- probes.log has 23 passes. Direct suspension receipts die with the session on sign-out and rejection, including a different account on the same owner. PracticeReport was mounted separately with the same session outbox. The first setup (extra.log) covered only the card and left the app free to speak in four cases. The corrected setup covers the app too, then dismisses its cover. It passes on head and both bases. This simulates coverage, not the full practice navigation.
- No synchronous second sent() found in production listeners. They update the form, navigate or request a reload. API completions are asynchronous. An injected listener can nest. Each unclaimed unseen report queues once on normal return, and a claimed outer receipt stays claimed across an inner throw. Two queues can share the one waiting slot as allowed. A throw still aborts remaining delivery and can lose that receipt, as before. The next receipt works. d8.log (25 failures) and old637.log (9) each include one additional expected failure after a throw because a fresh listenerless receipt never queued at either base.
- marks.txt proves injection and execution. dropBare drops wordless listenerless receipts (12 failures), claimTooLate queues even a claimed receipt while a form is open (8), spokenOnlyFree repeats iOS speech (796 alone, 1), forgetOuter resets the outer claim (4 synthetic nested failures). See dropBare.log, claimTooLate.log, repeat.log, outer.log.
- Simulated React Native only. No devices, real speech, live backend or CI. Full suite, typecheck and lint supplied by orchestrator. Scratch retained for copying.
