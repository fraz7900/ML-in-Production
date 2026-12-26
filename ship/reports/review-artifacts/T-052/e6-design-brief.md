# T-052 E6: the job that erases what a deleted account contained. Design first, no code

**What is promised** (contract `projects/yaarian/packages/shared/src/deletion.ts`, the app's sentences in `viewmodel/deletionTexts.ts`): after "Delete my account" the person is gone for everybody at once; profile, chats, calls and requests are erased from the running system by the date in the answer (30 days). Nothing erases them yet: `account_erasures` (migration 038) only notes the date. The job must run before the first deletion of the first outside test is 30 days old. It destroys data for good, so its design is written, reviewed and accepted before a line is built.

**You write:** one document, `ship/reports/review-artifacts/T-052/e6-design.md` in the main checkout `/home/fraz79/projects/paseo-trial-repo` (you may write only that file there). At most 350 lines, simple words. No code in the repository. You may try statements in a test database of your own (`yaarian_e6design_test`, dropped by you by its full name).

**Read:** the server at `ea314bd8` (all migrations, `auth/close-account.ts`, `delete-account.ts`, `replace.ts`, `staff/decide.ts`, `safety/`, `calls/`, `rooms/`, `talk/`, the sweeps that exist); `T-052/astra-a2/answers.md` (sections 2 to 5: what stays where, what E6 needs); `data/reviews/t052-e0-astra-r1.json`, `t052-e0a3-opus-r1.json`, `t052-e4-*`; in `ship/decisions.md`: D-498, D-504 to D-506, D-509, D-514, D-515, D-521, D-526, D-530; the briefs `T-052/e4-brief.md`, `T-053/k3c-brief.md`.

**Fixed by me; say so if one of them cannot stand:**
1. The account's row stays as an empty shell (id, line, status, bar with reason and end, the phone's hash only while a bar runs, times). Everything that says something about the person leaves it: profile, languages, interests, settings, age and terms, version, email time. The erasure row stays with it as the proof of the deletion.
2. A chat has two people. When one of them has deleted the account, the friendship can never come back, so its messages of BOTH sides, consents and notices go, on the date of the one who deleted.
3. A report lives by its own clock, never by this job: its copied evidence stays, a preserved one stays, and the job does not fail because of it. The reference from the report to the message must therefore be let go first (it was seen to stop the erasing of a message with SQLSTATE 23503).
4. Blocks and restrictions that protect ANOTHER living person stay as long as they can still protect somebody. Those that can protect nobody any more go.
5. The staff log is never touched (D-498).
6. Rooms, clean-up and webhook work that is not settled is never thrown away by a clock; the job waits for it and says so.
7. Also accounts that a phone replaced without a deletion (closed, no erasure row) are erased, with the same time after `closed_at`.
8. The job is slow and small: short transactions, one account at a time, bounded steps, the lock order that exists; it can be stopped at any point and goes on; running twice changes nothing; two servers by mistake do no harm. It never makes people's requests wait noticeably.
9. It proves its work: for each account "finished at", counted from what is left and not from what was sent; an overdue one gives a fixed word in the log and is shown by a check that the person who runs the server can call. Never an id, a handle or a content in a log line.
10. A switch that is off by default outside tests, and a dry run that only counts, for each table, what would go. The first real run in production is started by a human.

**Answer in the document**
- A table: every table and column that holds anything about a person; stays, is emptied, or goes; when; why; what still points to it; in which order.
- What the OTHER person sees before and after the date: list of friends, history of requests, an ended call, a report about an old message. Can they conclude from a change on day 30 that it was a deletion and not a block? What do we do about that?
- The handle: free again after the erasing, later, or never? Your recommendation with its danger (somebody else takes the name of a person whom others knew).
- A person who is suspended or banned and has deleted: what goes on day 30, what stays until the lift, what goes then.
- Backups: a restore brings erased people back. How does the job find out and erase them again, before the server serves anybody? What must the backup (T-051 H5) keep apart for that?
- The other copies: the database's own log of changes, freed pages, its error log, Redis, the app on the other phone. What is true, and which sentence of the app is not?
- Load: 100,000 messages of one account; 1,000 accounts due on one day. Which indexes are missing? Measured, not guessed.
- The slices, each at most about 400 lines with tests, in order; what is CRITICAL; which tests prove that nothing of a living person is ever erased (random histories compared with a model of what must stay).
- What only the user can decide: as numbered questions with options and your recommendation, simple words, few.

Rules for commands as in `T-052/e9c-review-brief.md`: short plain ones, no heredoc, no `sed`, no `rm`/`mv`, never `npx`; a dcg block is reported and not walked around; scratch only in `data/e6-design/` of your folder. The repository is public: no personal, cost or tester details; no legal analysis, only what our own promise needs.
End with: the ten decisions (kept, or changed and why), the user's questions, the slices, what you are not sure of.
