# F-T-030-941 reproduction at 989bd8a

From projects/yaarian/services/backend with shared built and loopback Postgres available, use an editor to apply this one-line mutation in src/consent/ordering.ts at line 109.

```diff
-    kind: "applied", high: writeSeq,
+    kind: "applied", high: writeSeq, ...{ writer },
```

Run `../../node_modules/.bin/vitest run src/consent-ordering.test.ts`. All 33 pass. Leave the mutant in place and restore only the test-first line from 9c15ba8 in src/consent-ordering.test.ts at line 74.

```diff
-    const reply = { high: decision.high, offer: decision.offer };
+    const { kind: _kind, ...reply } = decision;
```

Run the same command. The strict success assertion at line 77 fails in 25 tests. Reverse both edits in the editor and rerun. All 33 pass. This isolates the assertion change from the production implementation. The strict reply schema at packages/shared/src/consent-ordered.ts:77 allows only high and offer.
