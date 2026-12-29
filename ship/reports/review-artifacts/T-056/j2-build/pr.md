feat(yaarian): join taking a file in with giving a file out (T-056 J2)

Merges A6 (`5c219d065`) into A7, A8 and J1b (`0bc22b5ad`). Everything stays switched off: `KINDS` is empty,
`FILES=on` does not exist for a server, no route takes a file in. No new package.

Conflicts:
- `app.ts`: one import of `KINDS`/`ServedKind`, one option `fileKinds?: readonly ServedKind[]`, one `const fileKinds`
  for the route that gives (with the pool) and the receiver (with the pool and a kind).
- `limits.ts`: both sides' limits.
- `files/take.test.ts`: A7's title; the comment names both.

Not flagged by git: the test kind `picture` is now a `ServedKind` (given out to its owner only), and the receiver test
with a kind without types gives it `type` and `read`, so that the receiver is still the one that refuses it.

Closes F-T-056-471 (imports checked pair by pair), F-T-056-640 (`files_full` also when the word cannot be said) and
F-T-056-641 (one file goes through both halves).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
