# PR 141 D-186 delta at dc59749

Run npm ci --ignore-scripts and npm run build -w @yaarian/shared from projects/yaarian, then change to services/backend. Set R to the absolute T-030 review-artifacts directory. Use the repo isolated fixtures. Each command runs one file. The plugin transforms only the Vitest process. Disable filesystem module caching to avoid reusing a different mutation. Each mode starts fresh.

```bash
P="$R/pr141-r3-astra"
V=../../node_modules/.bin/vitest
F=src/consent-v3-routes.test.ts
"$V" run --no-fsModuleCache "$F" --reporter=verbose
for MODE in 1241 1242 1243 1262 1261 serial; do
  export MODE
  case $MODE in
    1243) filter="OFF takes" ;;
    1261|serial) filter="1201|1202 refuses|1203|computes warm-up" ;;
    *) filter=$MODE ;;
  esac
  "$V" run --no-fsModuleCache "$F" --config "$P-vitest.config.mjs" -t "$filter"
done
export MODE=probe PROBE="$P-probe.ts"
BASELINE="" "$V" run --no-fsModuleCache --silent=false --reporter=verbose "$F" --config "$P-loop.config.mjs" -t "r3 "
BASELINE=1 "$V" run --no-fsModuleCache --silent=false --reporter=verbose "$F" --config "$P-loop.config.mjs" -t "r3 loopback"
```

The five numeric modes should fail. Serial should pass. Use overlap-1261 and overlap-serial logs for the final overlap guard. The earlier soft assertion in 1261.log also raised an unrelated Vitest context error. The head probes include two failing body-deadline tests and two passing controls. BASELINE uses 47e1ab8 v3.ts with the head test harness. The only other changed file was the route test. The loopback test measures response headers on an ephemeral local HTTP port while the last JSON chunk is delayed. The first injected probe log predates the loopback addition. The head-probe and base-probe logs are definitive.
