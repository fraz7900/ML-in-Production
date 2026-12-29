feat(yaarian): upload places and the least speed (T-056 A6, 1 of 4)

Two parts for taking a file in, in `files/receive-parts.ts`. Nothing in this slice uses them.

- Places: one for a person, four on the server. A place is freed once.
- Reading a body into memory at 20 kB/s or faster after the first 3 s. Too slow gives 408, a body that ends early 400.
  After the 408 nothing more is collected.

## Test plan
- `src/files/receive-parts.test.ts`: a plain stream and a fake clock, no database
- typecheck, lint

🤖 Generated with [Claude Code](https://claude.com/claude-code)
