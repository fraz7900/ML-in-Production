## T-041 S7: the last practice trunk

`agent/T-041-practice-trunk-3`: P13a's head (`ed7813dc`) with the ordinary merge of P13b and P13c (`3db8cf39`). Nothing else.

### Conflicts

None: git merged every file by itself.

### Added here

No test: P13a changes the asker's joiner and runtime, P13b the asked side, the screens and the switch, and the meeting shows nothing that neither slice could.

### Checks

- `npm run typecheck`, `npm run lint`: pass.
- App tests: 215/215 suites, 3148 passed, 10 todo.
- `npm run test:e2e`: pass, the seven two-app scenarios included.
- `bash scripts/check.sh`: exit 0.
- Not run: the shared and backend suites (untouched here), a phone.
- No dependency added. `PRACTICE_SCREENS_ENABLED` stays off.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
