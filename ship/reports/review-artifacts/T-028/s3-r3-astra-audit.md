# T-028 slice 3 D-121 follow-up

Both MAJOR regressions remain open under their existing IDs. The original schedules pass. The new schedules exercise the same failures through the changed settlement paths. No separate finding for the same cause.

## #95 at 7ee7f88

The single-read probe fails at c2f0532 with verified revisions [1,2] and passes at 7ee7f88 with [2]. At b2d3638 both original UI cases publish [true,false]. Both pass after the restack at abcf31c and 8a20bf1.

With overlapping reads, revisionResource.ts line 73 sets applyingUntil to the highest outstanding sequence. Line 158 lets a different GET clear it on failure before the first read resumes. The failing isolated test publishes [1,2] at 7ee7f88 and 8a20bf1. At 8a20bf1 lines 117 and 224 the integration witness starts a resync, receives OFF, starts an explicit load, and delivers the successful POST and second GET rejection in the same turn. Subscribers see canCall [false,true,false] before settling on OFF. This demonstrates a published snapshot, with no inference about a painted frame. The older build b2d3638 publishes [true,true,false] in this schedule. The extra isolated schedule also exposes stale output on e95908d, before GET checking was added. The regression classification follows the original single-read case. The sequence mismatch noted in Opus 1903 can release checking early as well as late. The hold must belong to the read applying the confirmation or recording doubt.

## #94 at 8a20bf1

The original 1821 and Opus 1901 probes both fail at abcf31c and pass at 8a20bf1. Receipt ownership works for both orders of PUT reply promotion.

The failing schedule has a GET observe the first OFF before the PUT response arrives. Its confirmation commits revision 2 and the response waits. The OFF reply arrives, then the next ON echo is promoted. When the earlier GET completes, applyFresh line 234 unconditionally clears the newer ON statement. The last disable is retired against the OFF cache even though the latest successful write is ON. The PUT list is [false,true]. This fails at b2d3638, abcf31c and 8a20bf1, passes at 682c50f, and also passes with promotion disabled in a scratch mutant of 8a20bf1. The protection against an earlier confirmation needs to cover this read path too.

## Reproduction and checks

In a disposable mobile copy of the specified revision with the locked dependencies and built shared package, copy s3-r3-astra-95.test.ts into __tests__ for #95. For #94 also copy s3-r3-astra-94.test.ts and s3-r3-astra-ui.test.ts. Use the locked Jest executable with --runInBand --no-cache --runTestsByPath and each relative path. The new tests fail against the unmutated heads.

The #95 diff and #94 range-diff show only the two fixes, tests and restack context. The three round-2 files compare byte for byte to the test-only commits c2f0532 and abcf31c. Existing test changes comprise one import and an appended describe block in consentFixPass.test.ts. No existing assertion changed, no test removed or weakened. No new D-111 exception. Both diff checks passed.

At 8a20bf1 the locked install, typecheck, lint and YAARIAN_DB_TESTS=1 npm run test:m1 passed with registry and local service access. The restricted run could not bind local sockets. Shared 266, backend 177, mobile 441 passed with 10 todo. The four earlier Astra suites plus delta.test.ts passed 26/26. Findings 1801 through 1812 remain fixed.

## Mutation checks

Each change was isolated in its own scratch copy. The targeted tests caught all 16 changes when including the external 1901 probe.

- 1801 exclude reads from the total. 1802 ignore duplicate receipts.
- 1803 record settled duplicates. 1804 stop queue before resource close. 1805 skip rebuilding the retired snapshot. 1806 disable echo promotion.
- 1807 ignore attachRead. 1808 start recovery before backoff. 1809 omit strict confirm error parsing. 1810 skip open resync. 1811 bypass coalescing.
- 1812 select the stalled ON in both proof schedules. Both revision assertions fail at 2 instead of 3.
- 1821 clear stated on every higher offer, then separately disable settleReply. Two and one targeted tests fail respectively.
- 1822 ignore applyingUntil in checking. Five tests fail, including both UI cases.
- 1901 derive replyOf from the enqueue kind. All nine tests in consentFixPass and s3-r2-astra-94 pass, but the external Opus probe loses the final ON.

D-121 stops here for human review. No additional pass is authorized.
