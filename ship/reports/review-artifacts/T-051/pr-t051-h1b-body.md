## T-051 H1b: backend image and content check (not built yet)

Stacked on H2.

**What this brings for users:** nothing yet. Nothing is deployed or published.

**The image has not been pulled, built or started.** The `Dockerfile` and `.dockerignore` are untested.

**Changes**
- `services/backend/Dockerfile`: several stages, runtime packages only, runs as `node` (not root), `node` is process 1. Meant to run with a read-only file system.
- `.dockerignore`: everything is left out unless named.
- `npm run check:image -- <tag>` lists `/app` and fails on a `.env`, `.git`, `tsx`, or a test file or helper of our own. Test files inside other packages are counted, not refused.
- `npm run test:built -- <tag>` runs the end-to-end run against the image, with `--rm` and `--read-only`, on its own database.

**Base image** (from the public registry page)
- `node:24.23.0-trixie-slim`
- Digest `sha256:83079001d4ca6bf276035aa1c7b819b9542fc87a858a4fdc52ccc014bbf92143` (multi-platform)
- Pushed 2026-12-01; 82,875,896 bytes compressed for amd64. The size of our own image is not known yet.

**Tests**
- `npm run check:image` without a tag proves each content rule with one deliberate fault: passed.
- Full backend suite, typecheck, lint, `check.sh`, `test:e2e`, `test:built` (without an image): passed.

**Still to do, once building is allowed**
- Build the image, run the content check and the end-to-end run against it, record its size.

**Limits**
- The server and the LiveKit webhook listener listen on `127.0.0.1` only and there is no `HOST` setting, so the container works only with `--network host`; published ports reach nothing.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
