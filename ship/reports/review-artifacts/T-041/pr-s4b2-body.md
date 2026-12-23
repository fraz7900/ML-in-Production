## T-041: the four review minors of S4a (F-T-041-541 to 544), tests only

Stacked on the S4b branch `agent/T-041-s4b-room-rules`, cut off to keep S4b near its size limit.

- 541: a second journey walks the v2 and v3 consent routes, sockets of all three protocols, refusals, a missed and a declined
  call, the pushes `friend.request.accepted`, `consent.mutual` and `call.missed`, and the kept report row.
- 542: both dates are searched as text, as `Date` prints them, as seconds or milliseconds, and inside base64.
- 543: the writer scan states its limits and also reads `.mts`, `.cts`, `.mjs` and `.cjs`.
- 544: the older test keeps its title and assertions; the journey has its own title, and the header names what is not walked.

The reviewer's copies `leak_v2_route`, `leak_push_accepted`, `leak_ms_unnamed` and `leak_base64` each fail the new test at its
final search. `writer_mjs` was not run; a test of the scanned endings covers it.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
