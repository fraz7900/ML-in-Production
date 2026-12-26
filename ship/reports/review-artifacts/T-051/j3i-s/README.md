# T-051 J3i Astra review at e13b55f1

Run from the root with Node 24 and built shared files. All cases run in series. The Python runners use only the assigned yaarian_j3is_test on loopback and drop it at completion. Each injected case uses one Vitest worker with fsModuleCache off. loaded.log records transformations that ran, and logs/*.loaded records the second runner's test and child marks. The scripts in this folder are already prepared. prepare.py documents how the prior probes were ported.

1. `python3 -B data/j3i-s/run.py` runs the touched tests with warning stacks, replays the SQL in PostgreSQL, exercises the stripped-only reading and shutdown faults and calls the earlier run.mjs for the raw-only case, fallback faults and setup failures.
2. `python3 -B data/j3i-s/timing.py` aligns the interruption with the first maintenance query after the setup delay, repeats with a wider guard for measurement, then raises an error after WebSocket setup.
3. `python3 -B data/j3i-s/extra.py` observes the direction and size of held chunks, limits the proxy fault to Terminate packets, and checks combined setup and teardown failures. The outer rescue closes resources left by the simulated kill failure.
4. `node data/j3i-s/scan.mjs` compares four scanners and saves snapshots used by the remaining probes. `node data/j3i-s/locks.mjs` compares 27c2e354 and J3h with J3i, including the substitution sweep. `node data/j3i-s/comments.mjs` adds comments only to current queries and prints full rule diagnostics for J3h and J3i.
