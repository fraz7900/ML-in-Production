## T-041: the four review minors of S4a (F-T-041-541 to 544), tests only

Stacked on the S4b branch `agent/T-041-s4b-room-rules`, cut off to keep S4b near its size limit. Head: `b2f60d12`.

- 541: a second journey walks the v2 and v3 consent routes, sockets of all three protocols, refusals, a missed and a declined
  call, the pushes `friend.request.accepted`, `consent.mutual` and `call.missed`, and the kept report row.
- 542: both dates are searched as text, as `Date` prints them, as seconds or milliseconds, and inside base64.
- 543: the writer scan states its limits and also reads `.mts`, `.cts`, `.mjs` and `.cjs`.
- 544: the older test keeps its title; the journey has its own title, and the header names what is not walked. The first version
  of the split did **not** keep its assertions: the own-profile, other-profile, discovery and profile-update replies were no
  longer searched for the email time (F-T-041-711, F-T-041-724).
- Fix pass 1: those four replies are searched for both times again (`ec92772e`). Four planted leaks of the email time, in the
  other profile (two forms), the own profile and the discovery reply, each turn the test red; the unchanged copy is green.

The reviewer's copies `leak_v2_route`, `leak_push_accepted`, `leak_ms_unnamed` and `leak_base64` each fail the new test at its
final search. `writer_mjs` was not run; a test of the scanned endings covers it.

Typecheck, lint and `scripts/check.sh` pass; the same suites as S4b: 747 passed, 7 skipped.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
