# T-051 H3b independent review

Reviewed b39992a7eb794a4ee1c458e3dab830e8a420c4ff against 376914760194a32fe97be0fbc382c8ca44a74008. The script and Caddyfile match aa6958e96. See result.json for findings and suggested repairs.

## Runs

From projects/yaarian, all exited 0.

```
flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install tsx scripts/try-front-door.ts yaarian-backend:t051-h9a
flock -w 7000 /tmp/yaarian-tests-b.lock npm run typecheck
flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install eslint scripts/try-front-door.ts
```

Image preflight plus 27 checks passed. The stand-in saw none of 25 refused requests. The real backend comparison gave 200 200 401 403 404 413. The outage returned empty 502 in 6 ms and recovery returned 200. Log search reported 40 lines, 19 values, no hits. The two Docker projects were yaarian-door-try-ef2f0026 and yaarian-set-try-4fdcc19e. Final filtered container and network lists were empty for both and for yaarian-door-rev-a.

From repository root with Node 24, run separately. The first two intentionally exit 1 on this head. The third prints the original checks' results and exits 0 when the experiment completes.

```
flock -w 7000 /tmp/yaarian-tests-b.lock node data/h3b-review/evidence.mjs
flock -w 7000 /tmp/yaarian-tests-b.lock node data/h3b-review/compatibility.mjs
flock -w 7000 /tmp/yaarian-tests-b.lock node data/h3b-review/retries.mjs
```

- evidence.mjs used the actual checks with controlled inputs. Four assertions failed as expected. Neither log-read failure, a ping alone, nor an upstream arrival with a correct redirect turned the respective check red.
- compatibility.mjs used the pinned image and loopback stand-in. At 100 and 12000 bytes both protocols returned 200. At 15000 and 17000 bytes HTTP/1.1 gave 200 and 431, HTTP/2 gave session errors. The advertised HTTP/2 header list size was 12608. The first run needed a manual stop of my temporary container after a session error. The saved version handles that error and cleaned up automatically.
- retries.mjs used the try-out's exact stand-in, sender and three relevant assertions. With lb_retries 2 the POST gave 502 with one arrival (ok), GET gave 502 with three arrivals (FAIL). With connection reuse the final pair gave 200 twice with three arrivals and one connection left (FAIL). Both log streams included startup and neither contained the caller address through stop. The remaining 21 rows were compared with the assertions by inspection only.

## Scope

The offline adaptation showed one explicit host on each listener, HTTP/1.1 and HTTP/2, disable_redirects, default issuance with OCSP stapling off, and exclusions for http.log, http.handlers and http.stdlib. Compose requires a nonempty domain and mounts door_data at /data in normal operation. The test policy named only door.test with the internal issuer. The production settings were never started. No external documentation or service was contacted. Public challenge handling, persistence on replacement, invalid configuration combinations, exhaustion, live connection replacement, simultaneous starts, Ctrl-C and the full protocol edge-case matrix remain unverified. No full suite was run.
