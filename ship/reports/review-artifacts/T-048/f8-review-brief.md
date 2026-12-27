# Review of F8, the report form and its words (T-048), app only: fresh Astra = S, fresh Opus = O. A SMALL review

You wrote none of it. Read first `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, Part D of `docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop. The orchestrator says go.

- Head `315100869609db2542666a1fd5025c4fae72f6db` (branch `agent/T-048-f8-report-words`), base `main` `964d5afd8f69f2d0c2f48efc17614e93af018846`. Three files: `src/ui/ReportPanel.tsx` (2 lines of behaviour), `src/viewmodel/safetyOutbox.ts` (about 25 lines), new `__tests__/f8ReportWords.test.ts`, all under `projects/yaarian/apps/mobile/`.
- Task: `f8-brief.md` beside this file. Builder's text, fault script and logs: `f8-build/`. They are claims, not evidence.
- The orchestrator decided during the build: the older test 579 stays as it is (an open form of another message never loses the words it shows, also inherited ones), and the submitted draft is noted under the report's content (`keyOf`), with no change in the network client.

## What must be true

1. **761:** after a late 204, changed words can be sent as a second report; unchanged words cannot be sent twice, also after the form was closed and opened again.
2. **817:** a report from a call's own form whose answer comes in time after the call's screen is gone is thanked once: not never, not twice. A Block from a call behaves as at the base.
3. **732 = 743:** a success or "Close" in the box forgets only the draft that was sent or closed. Equal words of another form stay. Words sent and unchanged are gone. The same words typed again in the same form count as sent.
4. **818, 819:** the two new tests turn red with their fault.

## Look hardest at

- `submittedDrafts`: every way in and out. Can an entry point to a draft that belongs to another form by now (two forms of one person, an inherited fallback, two reports with the same content, "Try again" from the box, a report without words)? Can it outlive its report, the session or a sign-out? It holds what a person wrote.
- Words lost: is there an order in which something the person typed and did not send disappears, and did not at the base?
- Words left: is there an order in which words that were sent come back in a form, and did not at the base?
- Thanks said twice now for a report from a call: the panel, the call's layer and the app's line together, on iOS and Android.
- Measure each doubt against the base: what was already so there is pre-existing.

Two planted faults of your own (O: three), jest's cache off (`--no-cache`), each proven loaded, on temporary copies or in memory; no tracked file stays changed.

**Known, not to be reported again:** 752, 753 second half, 800, 801, F-T-054-200, 220, 221; an answer in time under a cover; a late thanks with words, or beside a failed line, claimed behind the Block confirmation.

## Limits and result

First step after the "go": `git switch --detach 315100869609db2542666a1fd5025c4fae72f6db`, then check `git rev-parse HEAD`. Only your own worktree; scratch `data/f8-s/` (Astra) or `data/f8-o/` (Opus), made in a command of its own before the first log goes there. Untracked files that you find are not yours: leave them. No `npx`, `sed -i`, heredoc, `rm`, `mv`, no variable in a redirect, no `git checkout` of files, installs, containers, commits, pushes or subagents; end only processes of your own. At most four workers: the machine is short of memory. A dcg block: stop and report code and command (own scratch edits with the edit tool: D-583). For Codex: asking for escalated permission is the normal way out of your own sandbox; put scripts into your scratch and ask to run whole scripts, few and larger.

The orchestrator ran the whole app suite, typecheck and lint: do not repeat them.

`findings.json` in your scratch in the format of `docs/review-protocol.md`: ids `F-T-048-830` to `834` (Astra) or `835` to `839` (Opus), severity, class, cause tag, reproduction, `decision` null. Then the verdict for T-048 at the head (PASS or FAIL), what you ran, and what you did not run. Leave the scratch until the orchestrator has copied it.
