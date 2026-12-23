# T-039 S4.3c, small pass before the second reviewer

Folder `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind`, branch `agent/T-039-s4-3c-small-points` at `be038114`, new commits only. The first reviewer passed it. Findings: `data/reviews/s4-3c-opus-r1.json` in the main checkout, files in `ship/reports/review-artifacts/T-039/s4-3c-opus-r1/` (with a fake media library `fake-rtc/`).

1. **228 (rest):** a test that turns red when `verifyLiveKitMedia` calls the tone verdict with an empty list or not at all: run the live flow with the reviewer's fake media library, silent tones, and expect the audio failure (exit code 2), never 0.
2. **761:** the order as before: first the verdict on the tones, then the second statistics, so that a connection that drops during the tones still ends as "no audio" (2) and not as a broken proof (1). The test of point 1 with a dropped connection.
3. **763:** a test for each of the three parts of the 263 rule that can be broken unseen (list in the finding).
4. **764:** wait until the file with the process number has content before the test reads it.
5. **765:** the text: the order, and the right line counts.

About 100 lines, most of them tests. The rules of `s4-3c-brief.md` hold: no real Docker, LiveKit or phone; at most 2 workers (1 until 10:40, another author's full suite is going); each point broken once on purpose; typecheck, the `scripts` tsconfig, lint, `bash scripts/check.sh`. Push once, no pull request; text without results of reviews. Finish with the head, the lines, the breakages and the results.
