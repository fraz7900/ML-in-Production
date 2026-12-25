## T-041 S7: the practice trunk with the last fix passes

`agent/T-041-practice-trunk-2`, from P12 (`ec8b19dc`): merges of P10c (`0cee0ccf`), the steady phone test (`245dc322`) and P10d (`1495165e`).

### Conflicts

- P10c: none.
- Steady phone test: none.
- P10d: none; git joined `answerMachine.ts` (P10d's `swept` beside P10c's "covered / uncovered") and `meeting.ts` by itself.

### Added here

One test, in `__tests__/practiceOpenPoints.test.ts`: a yes is taken and no call follows while the panel lies over the next card; after "Close" that card is read before it is drawn. It fails with P10d's `swept` taken out.

### Checks

- `npm run typecheck`, `npm run lint`: pass.
- App tests: 212/212 suites, 3097 passed, 10 todo. The phone test passes in the full run.
- Shared tests: 377 passed.
- `npm run test:e2e`: pass, the seven two-app scenarios included (cancel against yes: 15 cancelled, 5 accepted, no call left).
- `bash scripts/check.sh`: exit 0.
- Not run: the backend suite, a phone.
- No dependency added. `PRACTICE_SCREENS_ENABLED` stays off.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
