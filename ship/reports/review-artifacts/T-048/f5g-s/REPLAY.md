# F5g · Astra S · 637021c2..d8b6aead

Run from the worktree root, with this folder at data/f5g-s. The only production delta is ReportPanel.tsx. FAULT=start substitutes that file from the base at transform time. marks.txt records injection and execution.

```sh
npm --prefix projects/yaarian run build:shared
git show 637021c2b494def8f41ff0538d9112523d5ab50e:projects/yaarian/apps/mobile/src/ui/ReportPanel.tsx > data/f5g-s/start.txt
cd projects/yaarian/apps/mobile
review_f5g() {
  ../../node_modules/.bin/jest --config ../../../../data/f5g-s/review.config.js --runInBand --no-cache --clearMocks --forceExit --verbose --testPathPatterns="$1" --testNamePattern="$2"
}
review_f5g 'data/f5g-s/orders\.test' 'bar( |-timeout )'
FAULT=start review_f5g 'data/f5g-s/orders\.test' 'bar( |-timeout )'
review_f5g 'data/f5g-s/orders\.test' '.'
review_f5g 'data/f5g-s/(a|e)\.test' 'E1|A3'
FAULT=start review_f5g 'data/f5g-s/(orders|e)\.test' 'bar( |-|$)|E1'
APPSIDE=1 review_f5g '__tests__/(f5gApp|t033-s3f-two-lines)\.test' '.'
APPSIDE=1 FAULT=start review_f5g '__tests__/t033-s3f-two-lines\.test' '701'
APPSIDE=1 FAULT=spokenOnlyFree review_f5g '__tests__/f5gApp\.test' '796'
APPSIDE=1 FAULT=afterLeave review_f5g '__tests__/f5gApp\.test' 'after leaving'
APPSIDE=1 FAULT=coverClaims review_f5g '__tests__/f5gApp\.test' 'one covered'
```

- **802**. Send from a message, wait 31 s, resend, get suspended, first 204 arrives, Check again restores the same session, retry fails. Eight failures at head, eight passes on base. Compare head.log and base.log by test name. The reverse order (bar-after, 204 before suspension) gives one at head and two on base. The outbox survives suspension but the listener at SignedInApp.tsx:278 does not. ReportPanel.tsx:306 assumes someone took the first receipt.
- **795 and 796**. Unchanged E1 and A3 pass 18/18 (saved.log). Four E1 failures on base. Both changed suites pass 67/67 (app.log). 701 also passes on base. D-466 serializes form and box until after sent. Late replies always pass true. The event and CallLayer only submit Blocks.
- **Faults**. Dropping shown from useSpoken repeats iOS speech (repeat.log, 1 failure). Removing thank from the unseen guard doubles after leaving (afterLeave.log, 2). Claiming covered wordless receipts loses thanks (coverClaims.log, 8).
- Other 34 orders pass, including sign-out cancellation, a ring, Try again, another message or reason, reopening, wordless Block confirmation and draft cleanup. Practice card coverage by inspection. Simulated app only. Whole suite, lint and typecheck supplied by orchestrator. GitHub checks not verified.

