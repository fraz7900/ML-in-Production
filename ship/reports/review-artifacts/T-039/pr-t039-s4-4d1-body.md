## T-039 S4.4d, part 1b: the verdict of the two-phone run

Stacked on `agent/T-039-s4-4d1-reading` (part 1a). Development tooling: pure logic, it starts nothing and talks to no phone. Nothing calls it yet; part 2 feeds it.

- `scripts/phone-verdict.ts`: the rules of harness design section 4 for one 5-minute call, its End and a second call with Block. PASS, FAIL or UNKNOWN, one sentence per rule. A missing input is UNKNOWN.

### Limits
- The case of one phone beside the tone peer has no test of its own.
- A line is stamped when it reaches the computer, so a tap is placed by the fastest line of that phone; lateness counts against the run. End and Block must show within 4.5 s.
- What the server says (calls ended, new call refused) is an input; part 2 asks for it.
- Part 2 must stamp a dump when its reading has ended.
- The audio answers have not been compared with a dump of a real phone (see part 1a).

### Checks
Scripts type check, `npm run typecheck`, `npm run lint`, the script tests of both parts (30), the phone tests in `apps/mobile` (20), `bash scripts/check.sh`. 23 protections of the verdict taken out one at a time in a copy: each turns a test red.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
