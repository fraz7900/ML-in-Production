## T-051 H1: build the backend and start it with node alone

**What this brings for users:** nothing yet. It is needed before the backend can run anywhere but a developer's computer.

**Changes**
- `npm run build -w @yaarian/backend` compiles the server and the shared package to plain JavaScript with the TypeScript already installed. `npm start -w @yaarian/backend` runs it without `tsx`.
- `npm run test:built` runs friends, chat, calls and blocks against the built server, on a database that the run creates and drops.
- No new package, no change under a critical path.

**Tests** (`services/backend/src/build.test.ts`)
- The build holds no test, test helper or seed file.
- The built server starts with `node` alone in an empty folder, applies every migration and exits cleanly on SIGTERM.

**Results** (run on the top of the stack of three)
- Full backend suite: 158 files and 1926 tests passed, 1 file and 10 tests skipped.
- Typecheck, lint, `check.sh`, `test:e2e`, `test:built`: passed.

**Limits**
- The image is a separate slice (H1b).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
