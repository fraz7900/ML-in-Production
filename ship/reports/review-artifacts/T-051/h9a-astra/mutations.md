# H9a mutation checks on e024fd074995191d11d28ede23cf8bb7515c8a8f

In an isolated backend copy with the same migrations and dependencies, change only waiting.ts. Run src/staff/waiting.test.ts with database tests enabled and undo each change before the next. Locations refer to waiting.test.ts. The first six runs selected the named test or group.

| Change | Observed |
|---|---|
| Pass URGENT.slice(1) | L39 minor_safety expected 1, got 0 |
| Remove AND opened_at IS NULL | L48 ordinary/opened/closed expected 0, got 2 |
| max instead of min | L56 oldest expected 30, got 2 |
| GREATEST(-999, ...) | L62 future expected 0, got -5 hours |
| Use only the literal account as the exclusion array | L73 every account expected zero waiting and 2 own, got 1 of each |
| READ WRITE | L89 read-only view raised writable |
| F-T-051-880 add NOT preserved AND to the WHERE | All 12 passed |
| F-T-051-880 replace the CLI call with await urgentWaiting(pool, account) then use the result of urgentWaiting(pool) | All 12 passed |
| F-T-051-881 change LOOK_BUDGET_MS from 2_000 to 4_000 | The held-lock test passed |
